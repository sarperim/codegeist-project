import type {
  ConflictAlert,
  IssueSpecState,
  MatchedDocResult,
  ProjectSettings,
} from '../../shared/types';
import { detectConflicts } from './conflictService';
import { getPageById, searchCandidatePages } from './confluenceService';
import { getIssue } from './jiraApiService';
import { syncIssueToJira } from './jiraSyncService';
import {
  getIssueState,
  getProjectSettings,
  saveIssueState,
} from './kvsService';
import { computeSourceHash, mergeIssueDocs } from './mergeService';
import { evaluateSingleCandidate, scoreCandidates } from './scoringService';

export async function scanIssue(
  issueKey: string,
  projectKeyHint?: string,
  options?: {
    force?: boolean;
    useUserContext?: boolean;
    sync?: boolean;
    preserveRovo?: boolean;
  }
): Promise<{ state: IssueSpecState; settings: ProjectSettings; skipped: boolean }> {
  const issue = await getIssue(issueKey, options?.useUserContext ?? false);
  const projectKey = (projectKeyHint ?? issue.projectKey).toUpperCase();
  const settings = await getProjectSettings(projectKey);
  const existing = await getIssueState(issueKey);
  const sourceHash = computeSourceHash(issue);

  if (!options?.force && existing && existing.sourceHash === sourceHash) {
    return { state: existing, settings, skipped: true };
  }

  const candidates = await searchCandidatePages(settings, {
    useUserContext: options?.useUserContext ?? false,
  });

  const scoredDocs = scoreCandidates(issue, candidates, settings.minConfidence);
  const mergedDocs = mergeIssueDocs(scoredDocs, existing, {
    preserveRovo: options?.preserveRovo ?? true,
  });
  const conflicts = detectConflicts(mergedDocs, existing?.conflicts);

  let nextState: IssueSpecState = {
    issueKey: issue.issueKey,
    projectKey,
    docs: mergedDocs,
    conflicts,
    pinnedPageIds: existing?.pinnedPageIds ?? [],
    removedPageIds: existing?.removedPageIds ?? [],
    sourceHash,
    managedCommentId: existing?.managedCommentId,
    syncedTarget: existing?.syncedTarget ?? 'NONE',
    auditLevel:
      options?.preserveRovo && existing?.auditLevel === 'ROVO_AUDITED'
        ? 'ROVO_AUDITED'
        : 'AUTO_CQL',
    lastSyncedAt: existing?.lastSyncedAt,
  };

  const shouldSync = options?.sync ?? settings.autoSync;
  if (shouldSync) {
    nextState = await syncIssueToJira(nextState, settings);
  }

  const saved = await saveIssueState(issue.issueKey, nextState);
  return { state: saved, settings, skipped: false };
}

export async function removeIssueDoc(
  issueKey: string,
  projectKeyHint: string | undefined,
  pageId: string
): Promise<IssueSpecState> {
  const existing = await getIssueState(issueKey);
  const projectKey = (projectKeyHint ?? existing?.projectKey ?? issueKey.split('-')[0]).toUpperCase();
  const settings = await getProjectSettings(projectKey);

  const removedPageIds = Array.from(
    new Set([...(existing?.removedPageIds ?? []), pageId])
  );
  const pinnedPageIds = (existing?.pinnedPageIds ?? []).filter((id) => id !== pageId);
  const docs = (existing?.docs ?? []).filter((d) => d.pageId !== pageId);
  const conflicts = detectConflicts(docs, existing?.conflicts);

  let nextState: IssueSpecState = {
    issueKey: issueKey.toUpperCase(),
    projectKey,
    docs,
    conflicts,
    pinnedPageIds,
    removedPageIds,
    sourceHash: existing?.sourceHash ?? '',
    managedCommentId: existing?.managedCommentId,
    syncedTarget: existing?.syncedTarget ?? 'NONE',
    auditLevel: existing?.auditLevel ?? 'AUTO_CQL',
    lastSyncedAt: existing?.lastSyncedAt,
  };

  nextState = await syncIssueToJira(nextState, settings);
  return saveIssueState(issueKey, nextState);
}

export async function pinIssueDoc(
  issueKey: string,
  projectKeyHint: string | undefined,
  pageId: string
): Promise<IssueSpecState> {
  const page = await getPageById(pageId, true);
  if (!page) {
    throw new Error(`Confluence page ${pageId} not found or inaccessible.`);
  }

  const existing = await getIssueState(issueKey);
  const projectKey = (projectKeyHint ?? existing?.projectKey ?? issueKey.split('-')[0]).toUpperCase();
  const settings = await getProjectSettings(projectKey);

  const pinnedDoc = evaluateSingleCandidate(
    page,
    'MANUAL_PIN',
    100,
    'Manually pinned by engineer.'
  );

  const removedPageIds = (existing?.removedPageIds ?? []).filter((id) => id !== pageId);
  const pinnedPageIds = Array.from(new Set([...(existing?.pinnedPageIds ?? []), pageId]));

  const filteredExisting = (existing?.docs ?? []).filter((d) => d.pageId !== pageId);
  const docs = [pinnedDoc, ...filteredExisting];
  const conflicts = detectConflicts(docs, existing?.conflicts);

  let nextState: IssueSpecState = {
    issueKey: issueKey.toUpperCase(),
    projectKey,
    docs,
    conflicts,
    pinnedPageIds,
    removedPageIds,
    sourceHash: existing?.sourceHash ?? '',
    managedCommentId: existing?.managedCommentId,
    syncedTarget: existing?.syncedTarget ?? 'NONE',
    auditLevel: existing?.auditLevel ?? 'AUTO_CQL',
    lastSyncedAt: existing?.lastSyncedAt,
  };

  nextState = await syncIssueToJira(nextState, settings);
  return saveIssueState(issueKey, nextState);
}

export async function applyRovoAudit(
  issueKey: string,
  rovoDocs: MatchedDocResult[],
  rovoConflicts: ConflictAlert[]
): Promise<IssueSpecState> {
  const issue = await getIssue(issueKey, true);
  const projectKey = issue.projectKey.toUpperCase();
  const settings = await getProjectSettings(projectKey);
  const existing = await getIssueState(issueKey);

  const normalizedIncoming = rovoDocs.map((d) => ({
    ...d,
    source: 'ROVO_AUDIT' as const,
  }));

  const mergedDocs = mergeIssueDocs(normalizedIncoming, existing, {
    preserveRovo: false,
  });

  const normalizedRovoConflicts = rovoConflicts.map((c, idx) => ({
    ...c,
    id: c.id || `rovo:${idx}:${c.pageIds.join(':')}`,
    detectedBy: 'ROVO' as const,
  }));

  const conflicts = detectConflicts(mergedDocs, normalizedRovoConflicts);

  let nextState: IssueSpecState = {
    issueKey: issue.issueKey,
    projectKey,
    docs: mergedDocs,
    conflicts,
    pinnedPageIds: existing?.pinnedPageIds ?? [],
    removedPageIds: existing?.removedPageIds ?? [],
    sourceHash: computeSourceHash(issue),
    managedCommentId: existing?.managedCommentId,
    syncedTarget: existing?.syncedTarget ?? 'NONE',
    auditLevel: 'ROVO_AUDITED',
    lastSyncedAt: existing?.lastSyncedAt,
  };

  nextState = await syncIssueToJira(nextState, settings);
  return saveIssueState(issue.issueKey, nextState);
}
