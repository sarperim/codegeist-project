import api, { route } from '@forge/api';
import { MANAGED_MARKER, REMOTELINK_PREFIX } from '../../shared/constants';
import { markdownToAdf } from '../../shared/formatting';
import type { JiraIssueData, MatchedDocResult } from '../../shared/types';

interface AdfNodeLike {
  type?: string;
  text?: string;
  content?: AdfNodeLike[];
}

/**
 * Recursively extracts plain text from a Jira Cloud v3 Atlassian Document Format (ADF) field.
 */
export function extractTextFromAdf(node: unknown): string {
  if (!node) {
    return '';
  }
  if (typeof node === 'string') {
    return node;
  }
  if (typeof node !== 'object') {
    return '';
  }

  const adf = node as AdfNodeLike;
  const parts: string[] = [];
  if (typeof adf.text === 'string') {
    parts.push(adf.text);
  }
  if (Array.isArray(adf.content)) {
    for (const child of adf.content) {
      const childText = extractTextFromAdf(child);
      if (childText) {
        parts.push(childText);
      }
    }
  }

  const sep = adf.type === 'paragraph' || adf.type === 'heading' || adf.type === 'listItem' ? '\n' : ' ';
  return parts.join(sep).replace(/\n{3,}/g, '\n\n').trim();
}

export async function getIssue(
  issueKey: string,
  _useUserContext = false
): Promise<JiraIssueData> {
  const client = api.asApp();
  const res = await client.requestJira(
    route`/rest/api/3/issue/${issueKey}?fields=summary,description,labels,components,project`
  );

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Failed to fetch Jira issue ${issueKey} (${res.status}): ${text.slice(0, 300)}`);
  }

  const data = (await res.json()) as {
    key: string;
    fields: {
      summary?: string;
      description?: unknown;
      labels?: string[];
      components?: Array<{ name?: string }>;
      project?: { key?: string };
    };
  };

  return {
    issueKey: data.key,
    projectKey: data.fields.project?.key ?? issueKey.split('-')[0],
    summary: data.fields.summary ?? '',
    descriptionText: extractTextFromAdf(data.fields.description),
    labels: data.fields.labels ?? [],
    components: (data.fields.components ?? []).map((c) => c.name ?? '').filter(Boolean),
  };
}

export interface JiraRemoteLink {
  id: number;
  globalId?: string;
}

export async function getRemoteLinks(issueKey: string): Promise<JiraRemoteLink[]> {
  const res = await api.asApp().requestJira(
    route`/rest/api/3/issue/${issueKey}/remotelink`
  );
  if (!res.ok) {
    return [];
  }
  return (await res.json()) as JiraRemoteLink[];
}

export async function upsertRemoteLink(
  issueKey: string,
  doc: MatchedDocResult
): Promise<void> {
  const globalId = `${REMOTELINK_PREFIX}${doc.pageId}`;
  const res = await api.asApp().requestJira(
    route`/rest/api/3/issue/${issueKey}/remotelink`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        globalId,
        application: {
          type: 'com.atlassian.confluence',
          name: 'Confluence (SpecGuard)',
        },
        relationship: 'governed by',
        object: {
          url: doc.url,
          title: `[${doc.docType}] ${doc.title} (${doc.lifecycleStatus})`,
          summary: doc.rationale,
        },
      }),
    }
  );
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`RemoteLink upsert failed for ${doc.pageId} (${res.status}): ${body.slice(0, 200)}`);
  }
}

export async function deleteRemoteLinkByGlobalId(
  issueKey: string,
  globalId: string
): Promise<void> {
  await api.asApp().requestJira(
    route`/rest/api/3/issue/${issueKey}/remotelink?globalId=${globalId}`,
    { method: 'DELETE' }
  );
}

/**
 * Attempts to write Agent Context to a configured Jira custom field.
 * Returns false (triggering managed-comment fallback) if the field is missing or not on the edit screen.
 */
export async function updateCustomField(
  issueKey: string,
  fieldId: string,
  markdown: string
): Promise<boolean> {
  const adfRes = await api.asApp().requestJira(
    route`/rest/api/3/issue/${issueKey}`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fields: {
          [fieldId]: markdownToAdf(markdown),
        },
      }),
    }
  );

  if (adfRes.ok) {
    return true;
  }

  // Some custom field configurations expect plain string instead of ADF
  if (adfRes.status === 400) {
    const plainRes = await api.asApp().requestJira(
      route`/rest/api/3/issue/${issueKey}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fields: {
            [fieldId]: markdown,
          },
        }),
      }
    );
    if (plainRes.ok) {
      return true;
    }
  }

  return false;
}

interface RawComment {
  id: string;
  body?: unknown;
}

/**
 * Creates or updates in-place a single SpecGuard-managed comment on the issue (zero duplicates).
 */
export async function upsertManagedComment(
  issueKey: string,
  markdown: string,
  existingCommentId?: string
): Promise<string | undefined> {
  const adfBody = markdownToAdf(markdown);
  let targetCommentId = existingCommentId;

  if (!targetCommentId) {
    const listRes = await api.asApp().requestJira(
      route`/rest/api/3/issue/${issueKey}/comment?maxResults=50`
    );
    if (listRes.ok) {
      const data = (await listRes.json()) as { comments?: RawComment[] };
      const existing = (data.comments ?? []).find((c) =>
        extractTextFromAdf(c.body).includes(MANAGED_MARKER)
      );
      if (existing) {
        targetCommentId = existing.id;
      }
    }
  }

  if (targetCommentId) {
    const updateRes = await api.asApp().requestJira(
      route`/rest/api/3/issue/${issueKey}/comment/${targetCommentId}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ body: adfBody }),
      }
    );
    if (updateRes.ok) {
      return targetCommentId;
    }
  }

  const createRes = await api.asApp().requestJira(
    route`/rest/api/3/issue/${issueKey}/comment`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ body: adfBody }),
    }
  );
  if (!createRes.ok) {
    return undefined;
  }
  const created = (await createRes.json()) as { id?: string };
  return created.id;
}

export async function listTextFields(): Promise<Array<{ id: string; name: string }>> {
  try {
    const res = await api.asApp().requestJira(route`/rest/api/3/field`);
    if (!res.ok) {
      const errText = await res.text();
      console.warn(`Jira listTextFields failed (${res.status}): ${errText.slice(0, 200)}`);
      return [];
    }
    const fields = (await res.json()) as Array<{
      id?: string;
      name?: string;
      custom?: boolean;
      schema?: { type?: string; custom?: string };
    }>;

    return fields
      .filter(
        (f) =>
          f.custom &&
          f.id &&
          f.name &&
          (f.schema?.type === 'string' ||
            f.schema?.custom?.includes('textarea') ||
            f.schema?.custom?.includes('textfield'))
      )
      .map((f) => ({ id: f.id as string, name: f.name as string }));
  } catch (err) {
    console.warn('Jira listTextFields error:', err);
    return [];
  }
}

export async function createAgentContextField(): Promise<{ id: string; name: string }> {
  const res = await api.asApp().requestJira(route`/rest/api/3/field`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Agent Context (SpecGuard)',
      description:
        'Structured ADR and BA Spec guardrails synced by SpecGuard for AI coding agents.',
      type: 'com.atlassian.jira.plugin.system.customfieldtypes:textarea',
      searcherKey: 'com.atlassian.jira.plugin.system.customfieldtypes:textsearcher',
    }),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Failed to create custom field (${res.status}): ${err.slice(0, 300)}`);
  }

  const created = (await res.json()) as { id: string; name: string };
  return { id: created.id, name: created.name };
}
