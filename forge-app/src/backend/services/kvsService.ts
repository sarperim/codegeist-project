import { kvs } from '@forge/kvs';
import {
  DEFAULT_AUTO_SYNC,
  DEFAULT_COMMENT_FALLBACK,
  DEFAULT_LABELS,
  DEFAULT_MIN_CONFIDENCE,
  MAX_CHECKS_PER_DOC,
  MAX_RULE_LENGTH,
  MAX_RULES_PER_DOC,
} from '../../shared/constants';
import type { IssueSpecState, MatchedDocResult, ProjectSettings } from '../../shared/types';

function settingsKey(projectKey: string): string {
  return `settings:${projectKey.toUpperCase()}`;
}

function issueStateKey(issueKey: string): string {
  return `issue:${issueKey.toUpperCase()}:state`;
}

function truncateRule(rule: string): string {
  const cleaned = rule.replace(/\s+/g, ' ').trim();
  if (cleaned.length <= MAX_RULE_LENGTH) {
    return cleaned;
  }
  return `${cleaned.slice(0, MAX_RULE_LENGTH - 3)}...`;
}

function sanitizeDocForStorage(doc: MatchedDocResult): MatchedDocResult {
  return {
    pageId: doc.pageId,
    title: doc.title.slice(0, 200),
    spaceKey: doc.spaceKey,
    url: doc.url,
    docType: doc.docType,
    lifecycleStatus: doc.lifecycleStatus,
    supersededByRef: doc.supersededByRef,
    confidence: Math.max(0, Math.min(100, Math.round(doc.confidence))),
    source: doc.source,
    rationale: truncateRule(doc.rationale),
    mustRules: doc.mustRules.slice(0, MAX_RULES_PER_DOC).map(truncateRule),
    mustNotRules: doc.mustNotRules.slice(0, MAX_RULES_PER_DOC).map(truncateRule),
    verificationChecks: doc.verificationChecks.slice(0, MAX_CHECKS_PER_DOC).map(truncateRule),
    pageVersion: doc.pageVersion,
  };
}

export function defaultProjectSettings(projectKey: string): ProjectSettings {
  return {
    projectKey: projectKey.toUpperCase(),
    spaces: [],
    labels: [...DEFAULT_LABELS],
    autoSync: DEFAULT_AUTO_SYNC,
    minConfidence: DEFAULT_MIN_CONFIDENCE,
    commentFallback: DEFAULT_COMMENT_FALLBACK,
  };
}

export async function getProjectSettings(projectKey: string): Promise<ProjectSettings> {
  const stored = await kvs.get<ProjectSettings>(settingsKey(projectKey));
  if (!stored) {
    return defaultProjectSettings(projectKey);
  }
  return {
    ...defaultProjectSettings(projectKey),
    ...stored,
    projectKey: projectKey.toUpperCase(),
    spaces: Array.isArray(stored.spaces) ? stored.spaces : [],
    labels: Array.isArray(stored.labels) && stored.labels.length > 0 ? stored.labels : [...DEFAULT_LABELS],
  };
}

export async function saveProjectSettings(
  projectKey: string,
  settings: Partial<ProjectSettings>
): Promise<ProjectSettings> {
  const current = await getProjectSettings(projectKey);
  const next: ProjectSettings = {
    ...current,
    ...settings,
    projectKey: projectKey.toUpperCase(),
    spaces: (settings.spaces ?? current.spaces)
      .map((s) => {
        const trimmed = s.trim();
        return trimmed.startsWith('~') ? trimmed : trimmed.toUpperCase();
      })
      .filter(Boolean),
    labels: (settings.labels ?? current.labels)
      .map((l) => l.trim().toLowerCase())
      .filter(Boolean),
    minConfidence: Math.max(
      0,
      Math.min(100, Number(settings.minConfidence ?? current.minConfidence))
    ),
  };
  await kvs.set(settingsKey(projectKey), next);
  return next;
}

export async function getIssueState(issueKey: string): Promise<IssueSpecState | undefined> {
  return kvs.get<IssueSpecState>(issueStateKey(issueKey));
}

/**
 * Persists IssueSpecState with NFR-07 hygiene (never storing raw Confluence HTML).
 */
export async function saveIssueState(
  issueKey: string,
  state: IssueSpecState
): Promise<IssueSpecState> {
  const sanitized: IssueSpecState = {
    ...state,
    issueKey: issueKey.toUpperCase(),
    projectKey: state.projectKey.toUpperCase(),
    docs: state.docs.map(sanitizeDocForStorage),
    pinnedPageIds: Array.from(new Set(state.pinnedPageIds)),
    removedPageIds: Array.from(new Set(state.removedPageIds)),
  };
  await kvs.set(issueStateKey(issueKey), sanitized);
  return sanitized;
}
