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
  const client = options?.useUserContext ? api.asUser() : api.asApp();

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

export async function findReplacementPage(
  settings: ProjectSettings,
  supersededByRef: string,
  excludePageId?: string
): Promise<ConfluenceCandidate | null> {
  const ref = supersededByRef.trim();
  if (!ref) {
    return null;
  }

  // If numeric page ID was supplied directly, try fetching it first
  if (/^\d+$/.test(ref) && ref !== excludePageId) {
    const direct = await getPageById(ref, false).catch(() => null);
    if (direct) {
      return direct;
    }
  }

  const normalizedRef = ref.toLowerCase();
  const pickMatch = (pool: ConfluenceCandidate[]): ConfluenceCandidate | null => {
    const filtered = pool.filter(
      (c) =>
        c.pageId !== excludePageId &&
        !c.labels.includes('deprecated') &&
        !c.labels.includes('superseded')
    );
    return (
      filtered.find((c) => c.title.toLowerCase().startsWith(normalizedRef)) ??
      filtered.find((c) => c.title.toLowerCase().includes(normalizedRef)) ??
      null
    );
  };

  const queryCandidates = await searchCandidatePages(settings, {
    query: ref,
    limit: 15,
  }).catch(() => []);
  const directHit = pickMatch(queryCandidates);
  if (directHit) {
    return directHit;
  }

  const broadCandidates = await searchCandidatePages(settings, {
    limit: 25,
  }).catch(() => []);
  return pickMatch(broadCandidates);
}

export async function getPageById(
  pageId: string,
  useUserContext = false
): Promise<ConfluenceCandidate | null> {
  const client = useUserContext ? api.asUser() : api.asApp();
  const res = await client.requestConfluence(
    route`/wiki/api/v2/pages/${pageId}?body-format=storage`
  );

  if (res.status === 404) {
    return null;
  }
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`Confluence v2 page fetch failed (${res.status}): ${body.slice(0, 300)}`);
  }

  const page = (await res.json()) as {
    id?: string;
    title?: string;
    spaceId?: string;
    version?: { number?: number };
    _links?: { webui?: string; base?: string };
    body?: { storage?: { value?: string } };
  };
  if (!page.id || !page.title) {
    return null;
  }

  let labels: string[] = [];
  const labelRes = await client.requestConfluence(
    route`/wiki/api/v2/pages/${pageId}/labels?limit=25`
  );
  if (labelRes.ok) {
    const labelData = (await labelRes.json()) as {
      results?: Array<{ name?: string }>;
    };
    labels = (labelData.results ?? [])
      .map((l) => l.name?.toLowerCase().trim() ?? '')
      .filter(Boolean);
  }

  let spaceKey = page.spaceId ?? 'UNKNOWN';
  if (page.spaceId) {
    const spaceRes = await client.requestConfluence(
      route`/wiki/api/v2/spaces/${page.spaceId}`
    );
    if (spaceRes.ok) {
      const spaceData = (await spaceRes.json()) as { key?: string };
      if (spaceData.key) {
        spaceKey = spaceData.key;
      }
    }
  }

  const webui = page._links?.webui ?? `/spaces/${spaceKey}/pages/${page.id}`;
  const base = page._links?.base ?? '';
  const url = webui.startsWith('http') ? webui : `${base}${webui}`;

  return {
    pageId: String(page.id),
    title: page.title.trim(),
    spaceKey,
    url,
    labels,
    plainText: stripConfluenceHtml(page.body?.storage?.value ?? ''),
    pageVersion: page.version?.number,
  };
}

export async function getLatestPageVersions(
  pageIds: string[],
  useUserContext = false
): Promise<Record<string, number>> {
  const uniqueIds = Array.from(new Set(pageIds.filter(Boolean)));
  if (uniqueIds.length === 0) {
    return {};
  }

  const client = useUserContext ? api.asUser() : api.asApp();
  const settled = await Promise.allSettled(
    uniqueIds.map(async (pageId) => {
      const res = await client.requestConfluence(
        route`/wiki/api/v2/pages/${pageId}`
      );
      if (!res.ok) {
        return null;
      }
      const data = (await res.json()) as { version?: { number?: number } };
      return typeof data.version?.number === 'number'
        ? { pageId, version: data.version.number }
        : null;
    })
  );

  const versions: Record<string, number> = {};
  for (const item of settled) {
    if (item.status === 'fulfilled' && item.value) {
      versions[item.value.pageId] = item.value.version;
    }
  }
  return versions;
}

export async function listSpaces(
  useUserContext = false
): Promise<Array<{ key: string; name: string }>> {
  try {
    const client = useUserContext ? api.asUser() : api.asApp();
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

async function upgradePageToV2(
  pageId: string,
  title: string,
  v2StorageHtml: string,
  message?: string
): Promise<void> {
  const res = await api.asApp().requestConfluence(
    route`/wiki/api/v2/pages/${pageId}`,
    {
      method: 'PUT',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        id: String(pageId),
        status: 'current',
        title,
        body: {
          representation: 'storage',
          value: v2StorageHtml,
        },
        version: {
          number: 2,
          message: message ?? 'Updated requirements (v2) for SpecGuard drift demo',
        },
      }),
    }
  );
  if (!res.ok) {
    const errText = await res.text();
    console.warn(
      `Demo v2 upgrade skipped for "${title}" (${res.status}): ${errText.slice(0, 200)}`
    );
  }
}

export async function seedDemoPages(
  spaceKey: string
): Promise<{ created: string[]; skipped: string[] }> {
  const client = api.asApp();
  const created: string[] = [];
  const skipped: string[] = [];

  // 1. Resolve numeric v2 spaceId from spaceKey
  const spaceRes = await client.requestConfluence(
    route`/wiki/api/v2/spaces?keys=${spaceKey}&limit=1`
  );
  if (!spaceRes.ok) {
    const errText = await spaceRes.text();
    throw new Error(
      `Failed to resolve Confluence space "${spaceKey}" (${spaceRes.status}): ${errText.slice(0, 250)}`
    );
  }
  const spaceData = (await spaceRes.json()) as {
    results?: Array<{ id?: string; key?: string }>;
  };
  const spaceId = spaceData.results?.[0]?.id;
  if (!spaceId) {
    throw new Error(`Confluence space "${spaceKey}" was not found.`);
  }

  for (const page of DEMO_SEED_PAGES) {
    // 2. Check idempotently if page title already exists in this space
    const existingRes = await client.requestConfluence(
      route`/wiki/api/v2/pages?space-id=${spaceId}&title=${page.title}&limit=1`
    );
    if (existingRes.ok) {
      const existingData = (await existingRes.json()) as {
        results?: Array<{ id?: string; version?: { number?: number } }>;
      };
      const existing = existingData.results?.[0];
      if (existing?.id) {
        if (page.v2StorageHtml && (existing.version?.number ?? 1) === 1) {
          await upgradePageToV2(
            String(existing.id),
            page.title,
            page.v2StorageHtml,
            page.v2VersionMessage
          );
        }
        skipped.push(page.title);
        continue;
      }
    }

    // 3. Create page via Confluence REST API v2
    const createRes = await client.requestConfluence(
      route`/wiki/api/v2/pages`,
      {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          spaceId: String(spaceId),
          status: 'current',
          title: page.title,
          body: {
            representation: 'storage',
            value: page.storageHtml,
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

    if (createdPage.id && page.v2StorageHtml) {
      await upgradePageToV2(
        String(createdPage.id),
        page.title,
        page.v2StorageHtml,
        page.v2VersionMessage
      );
    }

    created.push(page.title);
  }

  return { created, skipped };
}
