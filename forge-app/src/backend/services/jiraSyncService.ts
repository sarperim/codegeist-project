import { REMOTELINK_PREFIX, SPECGUARD_ISSUE_PROPERTY_KEY } from '../../shared/constants';
import { formatAgentContextMarkdown } from '../../shared/formatting';
import { buildSpecGuardEntityProperty } from '../../shared/rules';
import type { IssueSpecState, ProjectSettings } from '../../shared/types';
import {
  buildRemoteLinkTitle,
  deleteRemoteLinkByGlobalId,
  getRemoteLinks,
  setIssueEntityProperty,
  updateCustomField,
  upsertManagedComment,
  upsertRemoteLink,
  type JiraRemoteLink,
} from './jiraApiService';

const REMOTELINK_CONCURRENCY = 5;

async function runInBatches<T>(
  items: T[],
  batchSize: number,
  worker: (item: T) => Promise<void>
): Promise<void> {
  for (let i = 0; i < items.length; i += batchSize) {
    const chunk = items.slice(i, i + batchSize);
    await Promise.all(chunk.map(worker));
  }
}

/**
 * Reconciles Remote Links and writes Agent Context to the configured Jira custom field
 * (with automatic managed-comment fallback when no custom field is bound/accessible).
 */
export async function syncIssueToJira(
  state: IssueSpecState,
  settings: ProjectSettings
): Promise<IssueSpecState> {
  // 1. Reconcile SpecGuard-owned Remote Links idempotently (diff before upsert, bounded concurrency)
  const existingLinks = await getRemoteLinks(state.issueKey);
  const existingByGlobalId = new Map<string, JiraRemoteLink>();
  for (const link of existingLinks) {
    if (link.globalId && link.globalId.startsWith(REMOTELINK_PREFIX)) {
      existingByGlobalId.set(link.globalId, link);
    }
  }

  const desiredGlobalIds = new Set(
    state.docs.map((doc) => `${REMOTELINK_PREFIX}${doc.pageId}`)
  );

  const docsToUpsert = state.docs.filter((doc) => {
    const globalId = `${REMOTELINK_PREFIX}${doc.pageId}`;
    const existing = existingByGlobalId.get(globalId);
    if (!existing) {
      return true;
    }
    const desiredTitle = buildRemoteLinkTitle(doc);
    return existing.object?.url !== doc.url || existing.object?.title !== desiredTitle;
  });

  await runInBatches(docsToUpsert, REMOTELINK_CONCURRENCY, async (doc) => {
    try {
      await upsertRemoteLink(state.issueKey, doc);
    } catch (err) {
      console.warn(`RemoteLink upsert warning for ${doc.pageId}:`, err);
    }
  });

  const orphanGlobalIds = existingLinks
    .map((link) => link.globalId)
    .filter(
      (globalId): globalId is string =>
        Boolean(
          globalId &&
            globalId.startsWith(REMOTELINK_PREFIX) &&
            !desiredGlobalIds.has(globalId)
        )
    );

  await runInBatches(orphanGlobalIds, REMOTELINK_CONCURRENCY, async (globalId) => {
    try {
      await deleteRemoteLinkByGlobalId(state.issueKey, globalId);
    } catch (err) {
      console.warn(`RemoteLink delete warning for ${globalId}:`, err);
    }
  });

  // 2. Write Agent Context Markdown to custom field or managed comment fallback
  const markdown = formatAgentContextMarkdown(state);
  let syncedTarget: IssueSpecState['syncedTarget'] = 'REMOTE_LINKS_ONLY';
  let managedCommentId = state.managedCommentId;

  if (settings.agentContextFieldId) {
    const wroteField = await updateCustomField(
      state.issueKey,
      settings.agentContextFieldId,
      markdown
    );
    if (wroteField) {
      syncedTarget = 'CUSTOM_FIELD';
    }
  }

  if (syncedTarget !== 'CUSTOM_FIELD' && settings.commentFallback) {
    const commentId = await upsertManagedComment(
      state.issueKey,
      markdown,
      state.managedCommentId
    );
    if (commentId) {
      managedCommentId = commentId;
      syncedTarget = 'MANAGED_COMMENT';
    }
  }

  // 3. Mirror structured summary into Jira Issue Property for native JQL indexing
  await setIssueEntityProperty(
    state.issueKey,
    SPECGUARD_ISSUE_PROPERTY_KEY,
    buildSpecGuardEntityProperty(state)
  );

  return {
    ...state,
    managedCommentId,
    syncedTarget,
    lastSyncedAt: new Date().toISOString(),
    lastError: undefined,
  };
}
