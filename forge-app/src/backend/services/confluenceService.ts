import api, { route } from '@forge/api';
import { DEFAULT_LABELS, MAX_CANDIDATES, MAX_PLAIN_TEXT_CHARS } from '../../shared/constants';
import type { ConfluenceCandidate, ProjectSettings } from '../../shared/types';
import { DEMO_SEED_PAGES } from './demoSeedData';

function escapeCqlString(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').trim();
}

/**
 * Builds a space- and label-scoped CQL query for ADR/BA discovery.
 */
export function buildCqlQuery(
  spaces: string[],
  labels: string[],
  searchQuery?: string
): string {
  const clauses: string[] = ['type = "page"'];

  const cleanSpaces = spaces
    .map((s) => {
      const trimmed = s.trim();
      return trimmed.startsWith('~') ? trimmed : trimmed.toUpperCase();
    })
    .filter(Boolean);
  if (cleanSpaces.length > 0) {
    clauses.push(`space in (${cleanSpaces.map((s) => `"${escapeCqlString(s)}"`).join(', ')})`);
  }

  const effectiveLabels = (labels.length > 0 ? labels : DEFAULT_LABELS)
    .map((l) => l.trim().toLowerCase())
    .filter(Boolean);
  if (effectiveLabels.length > 0) {
    clauses.push(`label in (${effectiveLabels.map((l) => `"${escapeCqlString(l)}"`).join(', ')})`);
  }

  if (searchQuery && searchQuery.trim().length > 0) {
    const escaped = escapeCqlString(searchQuery);
    clauses.push(`(title ~ "${escaped}" OR text ~ "${escaped}")`);
  }

  return `${clauses.join(' AND ')} ORDER BY lastmodified DESC`;
}

/**
 * Strips Confluence storage XHTML/macros while preserving heading and list boundaries.
 */
export function stripConfluenceHtml(storageHtml: string): string {
  if (!storageHtml) {
    return '';
  }

  let text = storageHtml
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<ac:parameter[^>]*>[\s\S]*?<\/ac:parameter>/gi, ' ')
    .replace(/<\/(h[1-6]|p|div|li|tr|blockquote)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li[^>]*>/gi, '\n- ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");

  text = text
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');

  if (text.length > MAX_PLAIN_TEXT_CHARS) {
    return text.slice(0, MAX_PLAIN_TEXT_CHARS);
  }
  return text;
}

interface RawConfluenceContent {
  id?: string;
  title?: string;
  space?: { key?: string };
  version?: { number?: number };
  _links?: { webui?: string; base?: string };
  metadata?: { labels?: { results?: Array<{ name?: string }> } };
  body?: { storage?: { value?: string } };
}

function mapContentToCandidate(
  item: RawConfluenceContent,
  siteBaseUrl?: string
): ConfluenceCandidate | null {
  if (!item.id || !item.title) {
    return null;
  }
  const webui = item._links?.webui ?? `/spaces/${item.space?.key ?? ''}/pages/${item.id}`;
  const base = item._links?.base ?? siteBaseUrl ?? '';
  const url = webui.startsWith('http') ? webui : `${base}${webui}`;
  const labels = (item.metadata?.labels?.results ?? [])
    .map((l) => l.name?.toLowerCase().trim() ?? '')
    .filter(Boolean);

  return {
    pageId: String(item.id),
    title: item.title.trim(),
    spaceKey: item.space?.key ?? 'UNKNOWN',
    url,
    labels,
    plainText: stripConfluenceHtml(item.body?.storage?.value ?? ''),
    pageVersion: item.version?.number,
  };
}

export async function searchCandidatePages(
  settings: ProjectSettings,
  options?: { query?: string; useUserContext?: boolean; limit?: number }
): Promise<ConfluenceCandidate[]> {
  const cql = buildCqlQuery(settings.spaces, settings.labels, options?.query);
  const limit = Math.min(options?.limit ?? MAX_CANDIDATES, MAX_CANDIDATES);
  const client = api.asApp();

  const res = await client.requestConfluence(
    route`/wiki/rest/api/content/search?cql=${cql}&expand=body.storage,metadata.labels,space,version&limit=${limit}`
  );

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Confluence CQL search failed (${res.status}): ${body.slice(0, 300)}`);
  }

  const data = (await res.json()) as {
    results?: RawConfluenceContent[];
    _links?: { base?: string };
  };

  const base = data._links?.base ?? '';
  const candidates: ConfluenceCandidate[] = [];
  for (const item of data.results ?? []) {
    const mapped = mapContentToCandidate(item, base);
    if (mapped) {
      candidates.push(mapped);
    }
  }
  return candidates;
}

export async function getPageById(
  pageId: string,
  _useUserContext = false
): Promise<ConfluenceCandidate | null> {
  const client = api.asApp();
  const res = await client.requestConfluence(
    route`/wiki/rest/api/content/${pageId}?expand=body.storage,metadata.labels,space,version`
  );

  if (res.status === 404) {
    return null;
  }
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Confluence page fetch failed (${res.status}): ${body.slice(0, 300)}`);
  }

  const data = (await res.json()) as RawConfluenceContent;
  return mapContentToCandidate(data);
}

export async function listSpaces(
  _useUserContext = false
): Promise<Array<{ key: string; name: string }>> {
  try {
    const client = api.asApp();
    const res = await client.requestConfluence(
      route`/wiki/rest/api/space?status=current&limit=50`
    );
    if (res.ok) {
      const data = (await res.json()) as {
        results?: Array<{ key?: string; name?: string }>;
      };
      return (data.results ?? [])
        .filter((s): s is { key: string; name: string } => Boolean(s.key && s.name))
        .map((s) => ({ key: s.key, name: s.name }));
    }

    const errText = await res.text();
    console.warn(`Confluence v1 listSpaces failed (${res.status}): ${errText.slice(0, 200)}`);

    const v2Res = await client.requestConfluence(
      route`/wiki/api/v2/spaces?limit=50`
    );
    if (!v2Res.ok) {
      const v2Err = await v2Res.text();
      console.warn(`Confluence v2 listSpaces failed (${v2Res.status}): ${v2Err.slice(0, 200)}`);
      return [];
    }
    const v2Data = (await v2Res.json()) as {
      results?: Array<{ key?: string; name?: string }>;
    };
    return (v2Data.results ?? [])
      .filter((s): s is { key: string; name: string } => Boolean(s.key && s.name))
      .map((s) => ({ key: s.key, name: s.name }));
  } catch (err) {
    console.warn('Confluence listSpaces error:', err);
    return [];
  }
}

export async function seedDemoPages(
  spaceKey: string
): Promise<{ created: string[]; skipped: string[] }> {
  const client = api.asApp();
  const created: string[] = [];
  const skipped: string[] = [];

  for (const page of DEMO_SEED_PAGES) {
    const existingRes = await client.requestConfluence(
      route`/wiki/rest/api/content?spaceKey=${spaceKey}&title=${page.title}&limit=1`
    );
    if (existingRes.ok) {
      const existingData = (await existingRes.json()) as {
        results?: Array<{ id?: string }>;
      };
      if ((existingData.results ?? []).length > 0) {
        skipped.push(page.title);
        continue;
      }
    }

    const createRes = await client.requestConfluence(
      route`/wiki/rest/api/content`,
      {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          type: 'page',
          title: page.title,
          space: { key: spaceKey },
          body: {
            storage: {
              value: page.storageHtml,
              representation: 'storage',
            },
          },
        }),
      }
    );

    if (!createRes.ok) {
      const errText = await createRes.text();
      throw new Error(
        `Failed to create "${page.title}" in space ${spaceKey} (${createRes.status}): ${errText.slice(0, 250)}`
      );
    }

    const createdPage = (await createRes.json()) as { id?: string };
    if (createdPage.id && page.labels.length > 0) {
      const labelRes = await client.requestConfluence(
        route`/wiki/rest/api/content/${createdPage.id}/label`,
        {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(
            page.labels.map((name) => ({ prefix: 'global', name }))
          ),
        }
      );
      if (!labelRes.ok) {
        const labelErr = await labelRes.text();
        console.warn(
          `Label warning for page ${createdPage.id} (${labelRes.status}): ${labelErr.slice(0, 200)}`
        );
      }
    }

    created.push(page.title);
  }

  return { created, skipped };
}
