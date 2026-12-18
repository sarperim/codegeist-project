import api, { route } from '@forge/api';
import {
  LEGACY_MANAGED_MARKER,
  MANAGED_MARKER,
  REMOTELINK_PREFIX,
} from '../../shared/constants';
import { markdownToAdf } from '../../shared/formatting';
import type {
  CreateRemediationResponse,
  IssueStatusCategory,
  JiraIssueData,
  MatchedDocResult,
  SeedDemoTicketResult,
  SpecGuardEntityProperty,
} from '../../shared/types';
import { DEMO_SEED_TICKETS } from './demoSeedData';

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

export interface JiraIssueMetadata {
  summary?: string;
  statusName?: string;
  statusCategory?: IssueStatusCategory;
}

export function normalizeStatusCategory(key?: string): IssueStatusCategory {
  const normalized = (key ?? '').toLowerCase();
  if (normalized === 'done') return 'done';
  if (normalized === 'indeterminate') return 'indeterminate';
  return 'new';
}

export async function getIssue(
  issueKey: string,
  useUserContext = false
): Promise<JiraIssueData> {
  const client = useUserContext ? api.asUser() : api.asApp();
  const res = await client.requestJira(
    route`/rest/api/3/issue/${issueKey}?fields=summary,description,labels,components,project,status`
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
      status?: {
        name?: string;
        statusCategory?: { key?: string };
      };
    };
  };

  return {
    issueKey: data.key,
    projectKey: data.fields.project?.key ?? issueKey.split('-')[0],
    summary: data.fields.summary ?? '',
    descriptionText: extractTextFromAdf(data.fields.description),
    labels: data.fields.labels ?? [],
    components: (data.fields.components ?? []).map((c) => c.name ?? '').filter(Boolean),
    statusName: data.fields.status?.name,
    statusCategory: data.fields.status?.statusCategory?.key
      ? normalizeStatusCategory(data.fields.status.statusCategory.key)
      : undefined,
  };
}

export interface JiraRemoteLink {
  id: number;
  globalId?: string;
  object?: {
    url?: string;
    title?: string;
    summary?: string;
  };
}

export function buildRemoteLinkTitle(doc: MatchedDocResult): string {
  return `[${doc.docType}] ${doc.title} (${doc.lifecycleStatus})`;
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
          title: buildRemoteLinkTitle(doc),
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
      const existing = (data.comments ?? []).find((c) => {
        const text = extractTextFromAdf(c.body);
        return text.includes(MANAGED_MARKER) || text.includes(LEGACY_MANAGED_MARKER);
      });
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

async function resolveDefaultIssueTypeId(
  projectKey: string
): Promise<{ id?: string; name?: string }> {
  try {
    const res = await api.asApp().requestJira(
      route`/rest/api/3/project/${projectKey}`
    );
    if (!res.ok) {
      return { name: 'Task' };
    }
    const project = (await res.json()) as {
      issueTypes?: Array<{ id?: string; name?: string; subtask?: boolean }>;
    };
    const nonSubtasks = (project.issueTypes ?? []).filter((t) => !t.subtask && t.id);
    const chosen =
      nonSubtasks.find((t) => /^task$/i.test(t.name ?? '')) ??
      nonSubtasks.find((t) => /task|story|issue/i.test(t.name ?? '')) ??
      nonSubtasks[0];
    return chosen?.id ? { id: chosen.id } : { name: 'Task' };
  } catch {
    return { name: 'Task' };
  }
}

async function listProjectIssueSummaries(
  projectKey: string
): Promise<Array<{ key: string; summary: string }>> {
  try {
    const jql = `project = "${projectKey}" ORDER BY created DESC`;
    const res = await api.asApp().requestJira(
      route`/rest/api/3/search/jql?jql=${jql}&fields=summary&maxResults=50`
    );
    if (!res.ok) {
      return [];
    }
    const data = (await res.json()) as {
      issues?: Array<{ key?: string; fields?: { summary?: string } }>;
    };
    return (data.issues ?? [])
      .filter((i): i is { key: string; fields?: { summary?: string } } => Boolean(i.key))
      .map((i) => ({ key: i.key, summary: i.fields?.summary ?? '' }));
  } catch {
    return [];
  }
}

export async function seedDemoJiraTickets(projectKey: string): Promise<{
  created: SeedDemoTicketResult[];
  skipped: SeedDemoTicketResult[];
}> {
  const normalizedProject = projectKey.trim().toUpperCase();
  const [existing, issueTypeField] = await Promise.all([
    listProjectIssueSummaries(normalizedProject),
    resolveDefaultIssueTypeId(normalizedProject),
  ]);

  const existingBySummary = new Map(
    existing.map((i) => [i.summary.trim().toLowerCase(), i.key])
  );

  const created: SeedDemoTicketResult[] = [];
  const skipped: SeedDemoTicketResult[] = [];
  const toCreate: typeof DEMO_SEED_TICKETS = [];

  for (const ticket of DEMO_SEED_TICKETS) {
    const existingKey = existingBySummary.get(ticket.summary.trim().toLowerCase());
    if (existingKey) {
      skipped.push({
        key: existingKey,
        summary: ticket.summary,
        scenario: ticket.scenario,
      });
    } else {
      toCreate.push(ticket);
    }
  }

  const createdResults = await Promise.all(
    toCreate.map(async (ticket) => {
      const res = await api.asApp().requestJira(route`/rest/api/3/issue`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fields: {
            project: { key: normalizedProject },
            issuetype: issueTypeField,
            summary: ticket.summary,
            description: markdownToAdf(ticket.descriptionMarkdown),
            labels: ticket.labels,
          },
        }),
      });

      if (!res.ok) {
        const err = await res.text();
        throw new Error(
          `Failed to create demo ticket "${ticket.summary}" (${res.status}): ${err.slice(0, 300)}`
        );
      }

      const createdData = (await res.json()) as { key: string };
      return {
        key: createdData.key,
        summary: ticket.summary,
        scenario: ticket.scenario,
      };
    })
  );

  created.push(...createdResults);
  return { created, skipped };
}

export async function getJiraUserDisplayName(
  accountId?: string
): Promise<string | undefined> {
  if (!accountId) {
    return undefined;
  }
  try {
    const res = await api.asApp().requestJira(
      route`/rest/api/3/user?accountId=${accountId}`
    );
    if (!res.ok) {
      return undefined;
    }
    const data = (await res.json()) as { displayName?: string };
    return data.displayName || undefined;
  } catch {
    return undefined;
  }
}

export async function getIssueMetadataByKeys(
  issueKeys: string[],
  useUserContext = false
): Promise<Record<string, JiraIssueMetadata>> {
  const validKeys = Array.from(
    new Set(
      issueKeys
        .map((k) => k.trim().toUpperCase())
        .filter((k) => /^[A-Z][A-Z0-9_]+-\d+$/.test(k))
    )
  ).slice(0, 100);

  if (validKeys.length === 0) {
    return {};
  }

  try {
    const jql = `key in (${validKeys.join(',')})`;
    const client = useUserContext ? api.asUser() : api.asApp();
    const res = await client.requestJira(
      route`/rest/api/3/search/jql?jql=${jql}&fields=summary,status&maxResults=100`
    );
    if (!res.ok) {
      return {};
    }
    const data = (await res.json()) as {
      issues?: Array<{
        key?: string;
        fields?: {
          summary?: string;
          status?: {
            name?: string;
            statusCategory?: { key?: string };
          };
        };
      }>;
    };
    const map: Record<string, JiraIssueMetadata> = {};
    for (const issue of data.issues ?? []) {
      if (issue.key) {
        map[issue.key] = {
          summary: issue.fields?.summary,
          statusName: issue.fields?.status?.name,
          statusCategory: issue.fields?.status?.statusCategory?.key
            ? normalizeStatusCategory(issue.fields.status.statusCategory.key)
            : undefined,
        };
      }
    }
    return map;
  } catch {
    return {};
  }
}

export async function getIssueSummariesByKeys(
  issueKeys: string[]
): Promise<Record<string, string>> {
  const metadata = await getIssueMetadataByKeys(issueKeys);
  const map: Record<string, string> = {};
  for (const [key, meta] of Object.entries(metadata)) {
    if (meta.summary) {
      map[key] = meta.summary;
    }
  }
  return map;
}

export async function createDriftRemediationTicket(params: {
  projectKey: string;
  sourceIssueKey: string;
  sourceIssueSummary?: string;
  specTitle: string;
  specUrl: string;
  fromVersion: number;
  toVersion: number;
  addedMust: string[];
  removedMust: string[];
  addedMustNot: string[];
  removedMustNot: string[];
  affectedFiles: string[];
}): Promise<CreateRemediationResponse> {
  const normalizedProject = params.projectKey.trim().toUpperCase();
  const issueTypeField = await resolveDefaultIssueTypeId(normalizedProject);
  const summary = `Spec Drift Remediation: ${params.sourceIssueKey} — ${params.specTitle} (v${params.fromVersion} → v${params.toVersion})`.slice(
    0,
    240
  );

  const lines: string[] = [
    `# Shipped Feature Drift Remediation`,
    `- **Impacted Ticket:** ${params.sourceIssueKey}${params.sourceIssueSummary ? ` (${params.sourceIssueSummary})` : ''}`,
    `- **Updated Specification:** ${params.specTitle} (\`v${params.fromVersion}\` -> \`v${params.toVersion}\`)`,
    params.specUrl ? `- **Confluence URL:** ${params.specUrl}` : '',
    '',
    '## Requirement Changes Since Implementation',
  ].filter(Boolean);

  for (const r of params.addedMust) lines.push(`- **+ Added MUST:** ${r}`);
  for (const r of params.addedMustNot) lines.push(`- **+ Added MUST NOT:** ${r}`);
  for (const r of params.removedMust) lines.push(`- **- Removed MUST:** ${r}`);
  for (const r of params.removedMustNot) lines.push(`- **- Removed MUST NOT:** ${r}`);

  if (
    params.addedMust.length === 0 &&
    params.addedMustNot.length === 0 &&
    params.removedMust.length === 0 &&
    params.removedMustNot.length === 0
  ) {
    lines.push('- *(Confluence page version incremented; review updated prose for subtle changes.)*');
  }

  if (params.affectedFiles.length > 0) {
    lines.push('', '## Previously Verified Code / Evidence');
    for (const file of params.affectedFiles) {
      lines.push(`- \`${file}\``);
    }
  }

  lines.push(
    '',
    '## Next Steps',
    '- Review the updated Confluence spec and update the shipped implementation accordingly.',
    '- Re-run coding agent verification and call `submit-compliance-report` once remediated.'
  );

  const res = await api.asApp().requestJira(route`/rest/api/3/issue`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fields: {
        project: { key: normalizedProject },
        issuetype: issueTypeField,
        summary,
        description: markdownToAdf(lines.join('\n')),
        labels: ['specguard-drift', 'remediation'],
      },
    }),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(
      `Failed to create remediation ticket (${res.status}): ${err.slice(0, 300)}`
    );
  }

  const created = (await res.json()) as { key: string };
  return { createdKey: created.key, summary };
}

export async function transitionIssueToDone(issueKey: string): Promise<boolean> {
  try {
    const res = await api.asApp().requestJira(
      route`/rest/api/3/issue/${issueKey}/transitions`
    );
    if (!res.ok) {
      return false;
    }
    const data = (await res.json()) as {
      transitions?: Array<{
        id?: string;
        name?: string;
        to?: { statusCategory?: { key?: string } };
      }>;
    };
    const transitions = data.transitions ?? [];
    const doneTransition =
      transitions.find(
        (t) => t.to?.statusCategory?.key?.toLowerCase() === 'done'
      ) ??
      transitions.find((t) =>
        /^(done|closed|resolved|complete)/i.test(t.name ?? '')
      );

    if (!doneTransition?.id) {
      return false;
    }

    const postRes = await api.asApp().requestJira(
      route`/rest/api/3/issue/${issueKey}/transitions`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transition: { id: doneTransition.id },
        }),
      }
    );
    return postRes.ok;
  } catch {
    return false;
  }
}

export async function setIssueEntityProperty(
  issueKey: string,
  propertyKey: string,
  value: SpecGuardEntityProperty
): Promise<boolean> {
  try {
    const res = await api.asApp().requestJira(
      route`/rest/api/3/issue/${issueKey}/properties/${propertyKey}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(value),
      }
    );
    if (!res.ok) {
      const errText = await res.text();
      console.warn(
        `setIssueEntityProperty failed for ${issueKey} (${res.status}): ${errText.slice(0, 200)}`
      );
      return false;
    }
    return true;
  } catch (err) {
    console.warn(`setIssueEntityProperty error for ${issueKey}:`, err);
    return false;
  }
}

export async function createTechDebtFollowUpTicket(params: {
  projectKey: string;
  parentIssueKey: string;
  specTitle: string;
  ruleType: 'MUST' | 'MUST_NOT';
  ruleText: string;
  reason: string;
  expiresAt?: string;
}): Promise<{ createdKey: string }> {
  const normalizedProject = params.projectKey.trim().toUpperCase();
  const issueTypeField = await resolveDefaultIssueTypeId(normalizedProject);
  const summary = `Waiver Tech Debt (${params.parentIssueKey}): ${params.ruleText}`.slice(
    0,
    240
  );

  const lines = [
    '# Waived Guardrail Tech Debt Follow-Up',
    `- **Parent Ticket:** ${params.parentIssueKey}`,
    `- **Specification:** ${params.specTitle}`,
    `- **Waived Rule (${params.ruleType}):** ${params.ruleText}`,
    `- **Waiver Reason:** ${params.reason}`,
    params.expiresAt ? `- **Waiver Expires:** ${params.expiresAt}` : '',
    '',
    '## Next Steps',
    '- Remediate the temporary guardrail exception and remove the waiver on the parent ticket.',
  ].filter(Boolean);

  const res = await api.asApp().requestJira(route`/rest/api/3/issue`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fields: {
        project: { key: normalizedProject },
        issuetype: issueTypeField,
        summary,
        description: markdownToAdf(lines.join('\n')),
        labels: ['specguard-waiver', 'tech-debt'],
      },
    }),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(
      `Failed to create waiver follow-up ticket (${res.status}): ${err.slice(0, 300)}`
    );
  }

  const created = (await res.json()) as { key: string };

  try {
    await api.asApp().requestJira(route`/rest/api/3/issueLink`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        type: { name: 'Relates' },
        inwardIssue: { key: created.key },
        outwardIssue: { key: params.parentIssueKey },
      }),
    });
  } catch (linkErr) {
    console.warn(`Issue link warning for ${created.key}:`, linkErr);
  }

  return { createdKey: created.key };
}

export async function listRecentOpenProjectIssues(
  projectKey?: string,
  maxResults = 30,
  useUserContext = false
): Promise<
  Array<{
    issueKey: string;
    projectKey: string;
    summary: string;
    descriptionText: string;
    statusName?: string;
    statusCategory?: IssueStatusCategory;
  }>
> {
  const normalizedProject = projectKey?.trim().toUpperCase();

  try {
    const jql = normalizedProject
      ? `project = "${normalizedProject}" AND statusCategory != Done ORDER BY updated DESC`
      : 'statusCategory != Done AND updated >= -365d ORDER BY updated DESC';
    const client = useUserContext ? api.asUser() : api.asApp();
    const res = await client.requestJira(
      route`/rest/api/3/search/jql?jql=${jql}&fields=summary,description,status,project&maxResults=${maxResults}`
    );
    if (!res.ok) {
      const errText = await res.text();
      console.warn(
        `listRecentOpenProjectIssues failed (${res.status}): ${errText.slice(0, 200)}`
      );
      return [];
    }
    const data = (await res.json()) as {
      issues?: Array<{
        key?: string;
        fields?: {
          summary?: string;
          description?: unknown;
          project?: { key?: string };
          status?: {
            name?: string;
            statusCategory?: { key?: string };
          };
        };
      }>;
    };
    return (data.issues ?? [])
      .filter((i): i is NonNullable<typeof i> & { key: string } => Boolean(i.key))
      .map((i) => ({
        issueKey: i.key,
        projectKey:
          i.fields?.project?.key ?? normalizedProject ?? i.key.split('-')[0],
        summary: i.fields?.summary ?? '',
        descriptionText: extractTextFromAdf(i.fields?.description),
        statusName: i.fields?.status?.name,
        statusCategory: i.fields?.status?.statusCategory?.key
          ? normalizeStatusCategory(i.fields.status.statusCategory.key)
          : undefined,
      }));
  } catch {
    return [];
  }
}

export async function listRecentJiraIssueKeys(
  projectKey?: string,
  maxResults = 15,
  useUserContext = false
): Promise<Array<{ issueKey: string; projectKey: string }>> {
  const normalizedProject = projectKey?.trim().toUpperCase();
  try {
    const jql = normalizedProject
      ? `project = "${normalizedProject}" ORDER BY updated DESC`
      : 'updated >= -365d ORDER BY updated DESC';
    const client = useUserContext ? api.asUser() : api.asApp();
    const res = await client.requestJira(
      route`/rest/api/3/search/jql?jql=${jql}&fields=project&maxResults=${maxResults}`
    );
    if (!res.ok) {
      const errText = await res.text();
      console.warn(
        `listRecentJiraIssueKeys failed (${res.status}): ${errText.slice(0, 200)}`
      );
      return [];
    }
    const data = (await res.json()) as {
      issues?: Array<{
        key?: string;
        fields?: { project?: { key?: string } };
      }>;
    };
    return (data.issues ?? [])
      .filter((i): i is NonNullable<typeof i> & { key: string } => Boolean(i.key))
      .map((i) => ({
        issueKey: i.key,
        projectKey:
          i.fields?.project?.key ?? normalizedProject ?? i.key.split('-')[0],
      }));
  } catch {
    return [];
  }
}

/**
 * Returns the uppercase keys of Jira projects the calling user has permission to browse.
 * Fails closed (returns empty Set) on API errors to prevent cross-project data leakage (NFR-04).
 */
export async function getBrowsableProjectKeys(
  useUserContext = true
): Promise<Set<string>> {
  const keys = new Set<string>();
  const client = useUserContext ? api.asUser() : api.asApp();
  let startAt = 0;
  const maxResults = 100;

  try {
    while (startAt < 500) {
      const res = await client.requestJira(
        route`/rest/api/3/project/search?action=browse&startAt=${startAt}&maxResults=${maxResults}`
      );
      if (!res.ok) {
        const errText = await res.text();
        console.warn(
          `getBrowsableProjectKeys failed (${res.status}): ${errText.slice(0, 200)}`
        );
        return keys;
      }

      const data = (await res.json()) as {
        values?: Array<{ key?: string }>;
        isLast?: boolean;
      };
      const values = data.values ?? [];
      for (const project of values) {
        if (project.key) {
          keys.add(project.key.trim().toUpperCase());
        }
      }

      if (data.isLast || values.length < maxResults) {
        break;
      }
      startAt += values.length;
    }
  } catch (err) {
    console.warn('getBrowsableProjectKeys error:', err);
  }

  return keys;
}
