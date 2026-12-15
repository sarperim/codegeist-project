import api, { route } from '@forge/api';
import { DEFAULT_LABELS, MAX_CANDIDATES, MAX_PLAIN_TEXT_CHARS } from '../../shared/constants';
import type { ConfluenceCandidate, ProjectSettings } from '../../shared/types';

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

  const cleanSpaces = spaces.map((s) => s.trim().toUpperCase()).filter(Boolean);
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

export async function getPageById(
  pageId: string,
  useUserContext = false
): Promise<ConfluenceCandidate | null> {
  const client = useUserContext ? api.asUser() : api.asApp();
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
  useUserContext = true
): Promise<Array<{ key: string; name: string }>> {
  const client = useUserContext ? api.asUser() : api.asApp();
  const res = await client.requestConfluence(
    route`/wiki/rest/api/space?type=global&status=current&limit=50`
  );
  if (!res.ok) {
    return [];
  }
  const data = (await res.json()) as {
    results?: Array<{ key?: string; name?: string }>;
  };
  return (data.results ?? [])
    .filter((s): s is { key: string; name: string } => Boolean(s.key && s.name))
    .map((s) => ({ key: s.key, name: s.name }));
}
