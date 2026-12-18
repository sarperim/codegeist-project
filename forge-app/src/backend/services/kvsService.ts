import { kvs, WhereConditions } from '@forge/kvs';
import {
  DEFAULT_AUTO_SYNC,
  DEFAULT_COMMENT_FALLBACK,
  DEFAULT_LABELS,
  DEFAULT_MIN_CONFIDENCE,
  MAX_CHECKS_PER_DOC,
  MAX_RULE_LENGTH,
  MAX_RULES_PER_DOC,
} from '../../shared/constants';
import type {
  ComplianceReport,
  IssueSpecState,
  MatchedDocResult,
  ProjectSettings,
  RuleWaiverRecord,
  SpecDriftRuleDiff,
} from '../../shared/types';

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

function extractSpaceFromUrl(url?: string): string | undefined {
  if (!url) return undefined;
  const match = url.match(/\/spaces\/([^/]+)\//i);
  return match?.[1];
}

export function sanitizeDocForStorage(
  doc: Partial<MatchedDocResult> & { pageId: string }
): MatchedDocResult {
  const rawMust = Array.isArray(doc.mustRules) ? doc.mustRules : [];
  const rawMustNot = Array.isArray(doc.mustNotRules) ? doc.mustNotRules : [];
  const mustRules = rawMust.slice(0, MAX_RULES_PER_DOC).map((r) => truncateRule(String(r)));
  const mustNotRules = rawMustNot.slice(0, MAX_RULES_PER_DOC).map((r) => truncateRule(String(r)));
  const extraTruncated =
    Math.max(0, rawMust.length - MAX_RULES_PER_DOC) +
    Math.max(0, rawMustNot.length - MAX_RULES_PER_DOC);
  const existingTruncated =
    typeof doc.truncatedRuleCount === 'number' && Number.isFinite(doc.truncatedRuleCount) && doc.truncatedRuleCount > 0
      ? Math.floor(doc.truncatedRuleCount)
      : 0;
  const totalTruncated = existingTruncated + extraTruncated;
  const sourceChars =
    typeof doc.sourceChars === 'number' && Number.isFinite(doc.sourceChars) && doc.sourceChars > 0
      ? Math.floor(doc.sourceChars)
      : undefined;

  const verificationChecks =
    Array.isArray(doc.verificationChecks) && doc.verificationChecks.length > 0
      ? doc.verificationChecks
          .slice(0, MAX_CHECKS_PER_DOC)
          .map((c) => truncateRule(String(c)))
      : [
          ...mustRules.map((r) => truncateRule(`MUST: ${r}`)),
          ...mustNotRules.map((r) => truncateRule(`MUST NOT: ${r}`)),
        ].slice(0, MAX_CHECKS_PER_DOC);

  const numericConfidence = Number(doc.confidence);
  const confidence = Number.isFinite(numericConfidence)
    ? Math.max(0, Math.min(100, Math.round(numericConfidence)))
    : 80;

  const numericLatestVersion = Number(doc.latestPageVersion);
  const latestPageVersion =
    Number.isFinite(numericLatestVersion) && numericLatestVersion > 0
      ? numericLatestVersion
      : undefined;

  let driftDiff: SpecDriftRuleDiff | undefined;
  if (doc.driftDiff && typeof doc.driftDiff === 'object') {
    const cleanRuleList = (items: unknown): string[] =>
      Array.isArray(items)
        ? items.slice(0, MAX_RULES_PER_DOC).map((r) => truncateRule(String(r)))
        : [];
    driftDiff = {
      fromVersion: Number(doc.driftDiff.fromVersion) || 1,
      toVersion: Number(doc.driftDiff.toVersion) || latestPageVersion || 1,
      addedMust: cleanRuleList(doc.driftDiff.addedMust),
      removedMust: cleanRuleList(doc.driftDiff.removedMust),
      addedMustNot: cleanRuleList(doc.driftDiff.addedMustNot),
      removedMustNot: cleanRuleList(doc.driftDiff.removedMustNot),
      detectedAt: String(doc.driftDiff.detectedAt ?? new Date().toISOString()),
    };
  }

  return {
    pageId: String(doc.pageId),
    title: String(doc.title ?? 'Untitled Spec').slice(0, 200),
    spaceKey: doc.spaceKey || extractSpaceFromUrl(doc.url) || 'CONFLUENCE',
    url: String(doc.url ?? ''),
    docType: doc.docType ?? 'ADR',
    lifecycleStatus: doc.lifecycleStatus ?? 'ACTIVE',
    supersededByRef: doc.supersededByRef,
    confidence,
    source: doc.source ?? 'AUTO_CQL',
    rationale: truncateRule(String(doc.rationale ?? 'Audited by SpecGuard.')),
    mustRules,
    mustNotRules,
    verificationChecks,
    pageVersion: doc.pageVersion,
    latestPageVersion,
    driftDiff,
    truncatedRuleCount: totalTruncated > 0 ? totalTruncated : undefined,
    sourceChars,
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
    conflictTerms:
      settings.conflictTerms !== undefined
        ? Array.from(
            new Set(
              settings.conflictTerms
                .map((t) => t.trim().toLowerCase())
                .filter((t) => t.length >= 2)
            )
          ).slice(0, 50)
        : current.conflictTerms,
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

export async function listAllIssueStates(limit = 100): Promise<IssueSpecState[]> {
  const results: IssueSpecState[] = [];
  let cursor: string | undefined;

  while (results.length < limit) {
    const pageLimit = Math.min(50, limit - results.length);
    let query = kvs
      .query()
      .where('key', WhereConditions.beginsWith('issue:'))
      .limit(pageLimit);
    if (cursor) {
      query = query.cursor(cursor);
    }

    const page = await query.getMany();
    for (const entry of page.results) {
      if (
        entry.key.endsWith(':state') &&
        entry.value &&
        typeof entry.value === 'object'
      ) {
        results.push(entry.value as IssueSpecState);
      }
    }

    if (!page.nextCursor || page.results.length === 0) {
      break;
    }
    cursor = page.nextCursor;
  }

  return results;
}

/**
 * Persists IssueSpecState with NFR-07 hygiene (never storing raw Confluence HTML).
 */
export async function saveIssueState(
  issueKey: string,
  state: IssueSpecState
): Promise<IssueSpecState> {
  const sanitizedDisabledRules: Record<string, string[]> = {};
  if (state.disabledRules) {
    for (const [pageId, keys] of Object.entries(state.disabledRules)) {
      if (Array.isArray(keys) && keys.length > 0) {
        sanitizedDisabledRules[pageId] = Array.from(new Set(keys.map(String)));
      }
    }
  }

  const sanitizedCustomRules = Array.isArray(state.customRules)
    ? state.customRules
        .slice(0, 15)
        .filter((r) => r && r.id && r.text)
        .map((r) => ({
          id: String(r.id),
          ruleType: r.ruleType === 'MUST_NOT' ? ('MUST_NOT' as const) : ('MUST' as const),
          text: truncateRule(String(r.text)),
          enabled: Boolean(r.enabled),
        }))
    : [];

  const sanitizedWaivers: Record<string, RuleWaiverRecord[]> = {};
  if (state.ruleWaivers) {
    for (const [pageId, records] of Object.entries(state.ruleWaivers)) {
      if (!Array.isArray(records) || records.length === 0) continue;
      const clean = records
        .filter((r) => r && r.ruleKey && r.ruleText)
        .map((r) => ({
          ruleKey: String(r.ruleKey),
          ruleType: r.ruleType === 'MUST_NOT' ? ('MUST_NOT' as const) : ('MUST' as const),
          ruleText: truncateRule(String(r.ruleText)),
          reason: String(r.reason ?? '').replace(/\s+/g, ' ').trim().slice(0, 200) || 'Ticket exception granted',
          waivedByAccountId: String(r.waivedByAccountId ?? 'unknown').slice(0, 128),
          waivedByName: r.waivedByName ? String(r.waivedByName).slice(0, 120) : undefined,
          waivedAt: String(r.waivedAt ?? new Date().toISOString()),
          expiresAt: r.expiresAt ? String(r.expiresAt).slice(0, 10) : undefined,
          followUpIssueKey: r.followUpIssueKey
            ? String(r.followUpIssueKey).trim().slice(0, 40)
            : undefined,
        }));
      if (clean.length > 0) {
        sanitizedWaivers[pageId] = clean;
      }
    }
  }

  let sanitizedReport: ComplianceReport | undefined;
  if (state.latestComplianceReport) {
    const r = state.latestComplianceReport;
    const checks = Array.isArray(r.checks)
      ? r.checks.slice(0, 30).map((c) => ({
          ruleText: truncateRule(String(c.ruleText ?? '')),
          status:
            c.status === 'FAIL'
              ? ('FAIL' as const)
              : c.status === 'WAIVED'
                ? ('WAIVED' as const)
                : ('PASS' as const),
          evidence: String(c.evidence ?? '').replace(/\s+/g, ' ').trim().slice(0, 300),
        }))
      : [];
    let verifiedSpecVersions: Record<string, number> | undefined;
    if (r.verifiedSpecVersions && typeof r.verifiedSpecVersions === 'object') {
      const entries = Object.entries(r.verifiedSpecVersions)
        .map(([k, v]) => [String(k), Number(v)] as const)
        .filter(([, v]) => Number.isFinite(v) && v > 0);
      if (entries.length > 0) {
        verifiedSpecVersions = Object.fromEntries(entries);
      }
    }

    sanitizedReport = {
      agentName: String(r.agentName ?? 'Coding Agent').slice(0, 80),
      submittedAt: String(r.submittedAt ?? new Date().toISOString()),
      summary: String(r.summary ?? '').replace(/\s+/g, ' ').trim().slice(0, 500),
      overallStatus:
        r.overallStatus === 'FAILED'
          ? 'FAILED'
          : r.overallStatus === 'PARTIAL'
            ? 'PARTIAL'
            : 'PASSED',
      passCount: Number(r.passCount) || 0,
      failCount: Number(r.failCount) || 0,
      waivedCount: Number(r.waivedCount) || 0,
      checks,
      verifiedSpecVersions,
    };
  }

  const sanitized: IssueSpecState = {
    ...state,
    issueKey: issueKey.toUpperCase(),
    projectKey: state.projectKey.toUpperCase(),
    issueStatusName: state.issueStatusName
      ? String(state.issueStatusName).trim().slice(0, 60)
      : undefined,
    issueStatusCategory: state.issueStatusCategory,
    docs: state.docs.map(sanitizeDocForStorage),
    pinnedPageIds: Array.from(new Set(state.pinnedPageIds)),
    removedPageIds: Array.from(new Set(state.removedPageIds)),
    disabledRules:
      Object.keys(sanitizedDisabledRules).length > 0
        ? sanitizedDisabledRules
        : undefined,
    ruleWaivers:
      Object.keys(sanitizedWaivers).length > 0 ? sanitizedWaivers : undefined,
    customRules:
      sanitizedCustomRules.length > 0 ? sanitizedCustomRules : undefined,
    latestComplianceReport: sanitizedReport,
  };
  await kvs.set(issueStateKey(issueKey), sanitized);
  return sanitized;
}
