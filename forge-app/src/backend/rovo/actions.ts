import { MAX_ROVO_EXCERPT_CHARS } from '../../shared/constants';
import {
  getEffectiveDocRules,
  getExpiredWaivers,
  hasDocDrift,
  isComplianceReportOutdated,
  isTicketImplemented,
  isWaiverExpired,
  makeRuleKey,
} from '../../shared/rules';
import type {
  ComplianceCheckResult,
  ConflictAlert,
  IssueSpecState,
  MatchedDocResult,
  McpChecklistResponse,
  McpGuardrailsResponse,
  McpSearchSpecsResponse,
  McpSubmitComplianceResponse,
  McpTokenTelemetry,
} from '../../shared/types';
import { searchCandidatePages } from '../services/confluenceService';
import { getIssue } from '../services/jiraApiService';
import { getIssueState, getProjectSettings } from '../services/kvsService';
import { evaluateSingleCandidate, scoreCandidates } from '../services/scoringService';
import {
  applyRovoAudit,
  scanIssue,
  submitComplianceReport,
} from '../services/specOrchestrator';

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

function parseJsonInput<T>(value: unknown, fallback: T): T {
  if (typeof value === 'string') {
    try {
      return JSON.parse(value) as T;
    } catch {
      return fallback;
    }
  }
  if (value !== undefined && value !== null) {
    return value as T;
  }
  return fallback;
}

/**
 * Pure helper: formats IssueSpecState into the structured rovo:mcp get-issue-guardrails payload.
 */
export function buildMcpGuardrailsResponse(state: IssueSpecState): McpGuardrailsResponse {
  const activeDocs = state.docs.filter(
    (d) => d.lifecycleStatus === 'ACTIVE' || d.lifecycleStatus === 'DRAFT'
  );

  const waivedRules: McpGuardrailsResponse['waivedRules'] = [];
  const activeSpecs = activeDocs.map((d) => {
    const eff = getEffectiveDocRules(d, state.disabledRules);
    const pageWaivers = state.ruleWaivers?.[d.pageId] ?? [];
    for (const text of eff.waivedMust) {
      const key = makeRuleKey('MUST', text);
      const audit = pageWaivers.find((w) => w.ruleKey === key);
      waivedRules.push({
        pageId: d.pageId,
        docTitle: d.title,
        ruleType: 'MUST',
        text,
        reason: audit?.reason,
        waivedBy: audit?.waivedByName ?? audit?.waivedByAccountId,
        waivedAt: audit?.waivedAt,
        expiresAt: audit?.expiresAt,
        isExpired: audit ? isWaiverExpired(audit) : false,
        followUpIssueKey: audit?.followUpIssueKey,
      });
    }
    for (const text of eff.waivedMustNot) {
      const key = makeRuleKey('MUST_NOT', text);
      const audit = pageWaivers.find((w) => w.ruleKey === key);
      waivedRules.push({
        pageId: d.pageId,
        docTitle: d.title,
        ruleType: 'MUST_NOT',
        text,
        reason: audit?.reason,
        waivedBy: audit?.waivedByName ?? audit?.waivedByAccountId,
        waivedAt: audit?.waivedAt,
        expiresAt: audit?.expiresAt,
        isExpired: audit ? isWaiverExpired(audit) : false,
        followUpIssueKey: audit?.followUpIssueKey,
      });
    }
    return {
      pageId: d.pageId,
      title: d.title,
      docType: d.docType,
      url: d.url,
      confidence: d.confidence,
      mustRules: eff.activeMust,
      mustNotRules: eff.activeMustNot,
      ...(d.truncatedRuleCount && d.truncatedRuleCount > 0
        ? { truncatedRuleCount: d.truncatedRuleCount }
        : {}),
    };
  });

  const customRules = (state.customRules ?? [])
    .filter((r) => r.enabled)
    .map((r) => ({ id: r.id, ruleType: r.ruleType, text: r.text }));

  const staleSpecs = state.docs
    .filter((d) => hasDocDrift(d))
    .map((d) => ({
      pageId: d.pageId,
      title: d.title,
      linkedVersion: d.pageVersion as number,
      latestVersion: d.latestPageVersion as number,
      driftDiff: d.driftDiff,
    }));

  const warnings = state.docs
    .filter((d) => d.lifecycleStatus === 'DEPRECATED' || d.lifecycleStatus === 'SUPERSEDED')
    .map((d) => ({
      pageId: d.pageId,
      title: d.title,
      lifecycleStatus: d.lifecycleStatus,
      supersededByRef: d.supersededByRef,
    }));

  const hasHighConflict = state.conflicts.some((c) => c.severity === 'HIGH');
  const shippedDriftDetected = staleSpecs.length > 0 && isTicketImplemented(state);
  const complianceReportOutdated = isComplianceReportOutdated(state);
  const expiredWaiverCount = getExpiredWaivers(state).length;

  const instruction = hasHighConflict
    ? 'BLOCKING CONFLICT DETECTED: Stop and ask the developer to resolve the conflicting ADRs before writing code. Still fetch the Confluence Page IDs below for context.'
    : shippedDriftDetected
      ? 'SHIPPED SPEC DRIFT DETECTED: One or more Confluence specs changed after this ticket was implemented/verified. Inspect staleSpecs (and driftDiff added/removed rules) and previously verified files in latestComplianceReport, retrofit the codebase to satisfy the updated rules, and call submit-compliance-report when finished.'
      : expiredWaiverCount > 0
        ? 'EXPIRED WAIVER DETECTED: One or more temporary rule waivers have expired. Treat expired rules as active requirements or ask the developer to renew/resolve the waiver before finishing.'
        : 'Fetch every Confluence Page ID listed in activeSpecs via Confluence MCP before writing code, obey all MUST/MUST NOT rules (plus customRules, ignoring non-expired waivedRules), and call submit-compliance-report with file-path evidence when finished.';

  const activeRuleCount =
    activeSpecs.reduce(
      (sum, s) => sum + s.mustRules.length + s.mustNotRules.length,
      0
    ) + customRules.length;
  const estimatedContextTokens = estimateTokens(
    JSON.stringify({ activeSpecs, customRules, waivedRules, conflicts: state.conflicts })
  );
  const rawFullDocsTokens = activeDocs.reduce(
    (sum, doc) =>
      sum +
      (doc.sourceChars && doc.sourceChars > 0
        ? Math.max(1, Math.ceil(doc.sourceChars / 4))
        : 1200),
    0
  );
  const estimatedFullDocsTokens = Math.max(
    estimatedContextTokens,
    rawFullDocsTokens
  );
  const compressionRatioPercent =
    estimatedFullDocsTokens > 0
      ? Math.max(
          0,
          Math.round((1 - estimatedContextTokens / estimatedFullDocsTokens) * 100)
        )
      : 0;

  const telemetry: McpTokenTelemetry = {
    activeSpecCount: activeSpecs.length,
    activeRuleCount,
    estimatedContextTokens,
    estimatedFullDocsTokens,
    compressionRatioPercent,
  };

  return {
    issueKey: state.issueKey,
    auditLevel: state.auditLevel,
    issueStatusCategory: state.issueStatusCategory,
    shippedDriftDetected,
    complianceReportOutdated,
    expiredWaiverCount,
    activeSpecs,
    customRules,
    waivedRules,
    staleSpecs,
    warnings,
    conflicts: state.conflicts,
    latestComplianceReport: state.latestComplianceReport,
    telemetry,
    instruction,
  };
}

/**
 * Pure helper: formats IssueSpecState into the structured rovo:mcp get-compliance-checklist payload.
 */
export function buildMcpChecklistResponse(state: IssueSpecState): McpChecklistResponse {
  const checklist: McpChecklistResponse['checklist'] = [];
  const activeDocs = state.docs.filter(
    (d) => d.lifecycleStatus === 'ACTIVE' || d.lifecycleStatus === 'DRAFT'
  );

  for (const doc of activeDocs) {
    const eff = getEffectiveDocRules(doc, state.disabledRules);
    eff.activeMust.forEach((rule, idx) => {
      checklist.push({
        id: `${doc.pageId}:must:${idx + 1}`,
        pageId: doc.pageId,
        docTitle: doc.title,
        ruleType: 'MUST',
        requirement: rule,
      });
    });
    eff.activeMustNot.forEach((rule, idx) => {
      checklist.push({
        id: `${doc.pageId}:must_not:${idx + 1}`,
        pageId: doc.pageId,
        docTitle: doc.title,
        ruleType: 'MUST_NOT',
        requirement: rule,
      });
    });
  }

  for (const custom of (state.customRules ?? []).filter((r) => r.enabled)) {
    checklist.push({
      id: `custom:${custom.id}`,
      pageId: 'TICKET-CUSTOM',
      docTitle: 'Ticket-Specific Custom Guardrail',
      ruleType: custom.ruleType,
      requirement: custom.text,
    });
  }

  return {
    issueKey: state.issueKey,
    hasBlockingConflicts: state.conflicts.some((c) => c.severity === 'HIGH'),
    conflicts: state.conflicts,
    checklist,
  };
}

// --- Rovo Agent Actions ---

export async function rovoFindSpecs(payload: {
  projectKey?: string;
  query?: string;
}) {
  const projectKey = (payload?.projectKey ?? '').trim().toUpperCase();
  if (!projectKey) {
    return { error: 'projectKey is required' };
  }

  const settings = await getProjectSettings(projectKey);
  const candidates = await searchCandidatePages(settings, {
    query: payload?.query,
    useUserContext: true,
    limit: 15,
  });

  return {
    projectKey,
    spaces: settings.spaces,
    labels: settings.labels,
    candidates: candidates.map((c) => ({
      pageId: c.pageId,
      title: c.title,
      spaceKey: c.spaceKey,
      url: c.url,
      labels: c.labels,
      excerpt: c.plainText.slice(0, MAX_ROVO_EXCERPT_CHARS),
    })),
  };
}

export async function rovoGetState(payload: { issueKey?: string }) {
  const issueKey = (payload?.issueKey ?? '').trim().toUpperCase();
  if (!issueKey) {
    return { error: 'issueKey is required' };
  }

  const [issue, state] = await Promise.all([
    getIssue(issueKey, true),
    getIssueState(issueKey),
  ]);
  const settings = await getProjectSettings(issue.projectKey);

  return {
    issue,
    settings,
    state: state ?? {
      issueKey,
      projectKey: issue.projectKey,
      docs: [],
      conflicts: [],
      pinnedPageIds: [],
      removedPageIds: [],
      sourceHash: '',
      syncedTarget: 'NONE',
      auditLevel: 'AUTO_CQL',
    },
  };
}

export async function rovoSaveGuardrails(payload: {
  issueKey?: string;
  docs?: unknown;
  docsJson?: unknown;
  conflicts?: unknown;
  conflictsJson?: unknown;
}) {
  const issueKey = (payload?.issueKey ?? '').trim().toUpperCase();
  if (!issueKey) {
    return { error: 'issueKey is required' };
  }

  const docs = parseJsonInput<MatchedDocResult[]>(
    payload?.docs ?? payload?.docsJson,
    []
  );
  const conflicts = parseJsonInput<ConflictAlert[]>(
    payload?.conflicts ?? payload?.conflictsJson,
    []
  );

  const saved = await applyRovoAudit(issueKey, docs, conflicts, {
    useUserContext: true,
  });
  return {
    issueKey: saved.issueKey,
    syncedTarget: saved.syncedTarget,
    auditLevel: saved.auditLevel,
    linkedDocCount: saved.docs.length,
    conflictCount: saved.conflicts.length,
    state: saved,
  };
}

// --- Forge-Hosted MCP Tools (rovo:mcp) ---

async function ensureIssueState(issueKey: string): Promise<IssueSpecState> {
  // Enforce caller read permission on the target Jira issue before returning stored KVS state (NFR-04)
  await getIssue(issueKey, true);
  const existing = await getIssueState(issueKey);
  if (existing) {
    return existing;
  }
  const result = await scanIssue(issueKey, undefined, {
    force: true,
    useUserContext: true,
  });
  return result.state;
}

export async function mcpGetGuardrails(payload: {
  issueKey?: string;
}): Promise<McpGuardrailsResponse> {
  const issueKey = (payload?.issueKey ?? '').trim().toUpperCase();
  if (!issueKey) {
    throw new Error('issueKey is required');
  }
  const state = await ensureIssueState(issueKey);
  return buildMcpGuardrailsResponse(state);
}

export async function mcpSearchSpecs(payload: {
  projectKey?: string;
  query?: string;
}): Promise<McpSearchSpecsResponse> {
  const projectKey = (payload?.projectKey ?? '').trim().toUpperCase();
  const query = (payload?.query ?? '').trim();
  if (!projectKey || !query) {
    throw new Error('projectKey and query are required');
  }

  const settings = await getProjectSettings(projectKey);
  const candidates = await searchCandidatePages(settings, {
    query,
    useUserContext: true,
    limit: 15,
  });

  const scored = scoreCandidates(
    {
      issueKey: `${projectKey}-SEARCH`,
      projectKey,
      summary: query,
      descriptionText: query,
      labels: [],
      components: [],
    },
    candidates,
    0
  );

  const results =
    scored.length > 0
      ? scored
      : candidates.map((c) => evaluateSingleCandidate(c, 'AUTO_CQL', 50));

  return {
    projectKey,
    query,
    results: results.map((d) => ({
      pageId: d.pageId,
      title: d.title,
      docType: d.docType,
      lifecycleStatus: d.lifecycleStatus,
      confidence: d.confidence,
      url: d.url,
      mustRules: d.mustRules,
      mustNotRules: d.mustNotRules,
    })),
  };
}

export async function mcpGetChecklist(payload: {
  issueKey?: string;
}): Promise<McpChecklistResponse> {
  const issueKey = (payload?.issueKey ?? '').trim().toUpperCase();
  if (!issueKey) {
    throw new Error('issueKey is required');
  }
  const state = await ensureIssueState(issueKey);
  return buildMcpChecklistResponse(state);
}

export function normalizeComplianceChecks(raw: unknown): ComplianceCheckResult[] {
  const parsed = parseJsonInput<unknown[]>(raw, []);
  if (!Array.isArray(parsed)) {
    return [];
  }
  return parsed
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item) => {
      const rawStatus = String(item.status ?? 'PASS').toUpperCase();
      const status: ComplianceCheckResult['status'] =
        rawStatus === 'FAIL'
          ? 'FAIL'
          : rawStatus === 'WAIVED'
            ? 'WAIVED'
            : 'PASS';
      return {
        ruleText: String(item.ruleText ?? item.requirement ?? 'Rule check').trim(),
        status,
        evidence:
          String(item.evidence ?? item.reasoning ?? 'Verified in implementation').trim(),
      };
    })
    .filter((c) => c.ruleText.length > 0);
}

export async function mcpSubmitComplianceReport(payload: {
  issueKey?: string;
  agentName?: string;
  summary?: string;
  checks?: unknown;
  checksJson?: unknown;
}): Promise<McpSubmitComplianceResponse> {
  const issueKey = (payload?.issueKey ?? '').trim().toUpperCase();
  if (!issueKey) {
    throw new Error('issueKey is required');
  }

  const checks = normalizeComplianceChecks(payload?.checks ?? payload?.checksJson);
  if (checks.length === 0) {
    throw new Error('checksJson must be a non-empty JSON array of { ruleText, status, evidence }.');
  }

  const saved = await submitComplianceReport(
    issueKey,
    {
      agentName: payload?.agentName,
      summary: payload?.summary,
      checks,
    },
    { useUserContext: true }
  );

  return {
    issueKey: saved.issueKey,
    report: saved.latestComplianceReport!,
    syncedTarget: saved.syncedTarget,
  };
}
