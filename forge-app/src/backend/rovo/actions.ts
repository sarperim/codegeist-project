import { MAX_ROVO_EXCERPT_CHARS } from '../../shared/constants';
import type {
  ConflictAlert,
  IssueSpecState,
  MatchedDocResult,
  McpChecklistResponse,
  McpGuardrailsResponse,
  McpSearchSpecsResponse,
} from '../../shared/types';
import { searchCandidatePages } from '../services/confluenceService';
import { getIssue } from '../services/jiraApiService';
import { getIssueState, getProjectSettings } from '../services/kvsService';
import { evaluateSingleCandidate, scoreCandidates } from '../services/scoringService';
import { applyRovoAudit, scanIssue } from '../services/specOrchestrator';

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
  const activeSpecs = state.docs
    .filter((d) => d.lifecycleStatus === 'ACTIVE' || d.lifecycleStatus === 'DRAFT')
    .map((d) => ({
      pageId: d.pageId,
      title: d.title,
      docType: d.docType,
      url: d.url,
      confidence: d.confidence,
      mustRules: d.mustRules,
      mustNotRules: d.mustNotRules,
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
  const instruction = hasHighConflict
    ? 'BLOCKING CONFLICT DETECTED: Stop and ask the developer to resolve the conflicting ADRs before writing code. Still fetch the Confluence Page IDs below for context.'
    : 'Fetch every Confluence Page ID listed in activeSpecs via Confluence MCP before writing code, obey all MUST/MUST NOT rules, and call get-compliance-checklist to self-verify your diff.';

  return {
    issueKey: state.issueKey,
    auditLevel: state.auditLevel,
    activeSpecs,
    warnings,
    conflicts: state.conflicts,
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
    doc.mustRules.forEach((rule, idx) => {
      checklist.push({
        id: `${doc.pageId}:must:${idx + 1}`,
        pageId: doc.pageId,
        docTitle: doc.title,
        ruleType: 'MUST',
        requirement: rule,
      });
    });
    doc.mustNotRules.forEach((rule, idx) => {
      checklist.push({
        id: `${doc.pageId}:must_not:${idx + 1}`,
        pageId: doc.pageId,
        docTitle: doc.title,
        ruleType: 'MUST_NOT',
        requirement: rule,
      });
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
    useUserContext: false,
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
    getIssue(issueKey, false),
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

  const saved = await applyRovoAudit(issueKey, docs, conflicts);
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
  const existing = await getIssueState(issueKey);
  if (existing) {
    return existing;
  }
  const result = await scanIssue(issueKey, undefined, {
    force: true,
    useUserContext: false,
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
