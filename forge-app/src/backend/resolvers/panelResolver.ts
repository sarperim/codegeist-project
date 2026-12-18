import Resolver from '@forge/resolver';
import { formatAgentContextMarkdown } from '../../shared/formatting';
import type {
  CreateRemediationResponse,
  IssueSpecState,
  PanelStateResponse,
  ProjectSettings,
  SearchDocsResponse,
} from '../../shared/types';
import { searchCandidatePages } from '../services/confluenceService';
import { getJiraUserDisplayName } from '../services/jiraApiService';
import { getIssueState, getProjectSettings } from '../services/kvsService';
import { classifyDocType, detectLifecycleStatus } from '../services/scoringService';
import {
  addCustomIssueRule,
  createRemediationForDrift,
  deleteCustomIssueRule,
  dismissOutdatedDocs,
  enrichStaleVersions,
  pinIssueDoc,
  removeIssueDoc,
  resolveIssueConflict,
  scanIssue,
  toggleCustomIssueRule,
  toggleIssueRule,
} from '../services/specOrchestrator';

const resolver = new Resolver();

export interface PanelRequestContext {
  accountId?: string;
  extension?: {
    issue?: { key?: string; id?: string };
    project?: { key?: string; id?: string };
  };
}

/**
 * Extracts the trusted Jira issue key strictly from Forge request context
 * rather than trusting client-supplied payload fields (NFR-04).
 */
export function resolveContextIssueKey(context: unknown): string {
  const ext = (context as PanelRequestContext | undefined)?.extension;
  const issueKey = ext?.issue?.key?.trim();
  if (!issueKey) {
    throw new Error('Missing Jira issue context');
  }
  return issueKey.toUpperCase();
}

/**
 * Extracts the trusted Jira project key strictly from Forge request context.
 */
export function resolveContextProjectKey(
  context: unknown,
  fallbackIssueKey?: string
): string {
  const ext = (context as PanelRequestContext | undefined)?.extension;
  const projectKey =
    ext?.project?.key?.trim() ||
    ext?.issue?.key?.trim().split('-')[0] ||
    fallbackIssueKey?.trim().split('-')[0];
  if (!projectKey) {
    throw new Error('Missing Jira project context');
  }
  return projectKey.toUpperCase();
}

function buildPanelResponse(
  state: IssueSpecState,
  settings: ProjectSettings
): PanelStateResponse {
  return {
    state,
    settings,
    agentContextPreview: formatAgentContextMarkdown(state),
  };
}

resolver.define('getIssueState', async (req): Promise<PanelStateResponse> => {
  const issueKey = resolveContextIssueKey(req.context);
  const resolvedProject = resolveContextProjectKey(req.context, issueKey);
  const existing = await getIssueState(issueKey);
  if (existing) {
    const [settings, enriched] = await Promise.all([
      getProjectSettings(resolvedProject),
      enrichStaleVersions(existing, {
        fetchStatus: true,
        computeDiffs: true,
        useUserContext: true,
      }),
    ]);
    return buildPanelResponse(enriched, settings);
  }

  const result = await scanIssue(issueKey, resolvedProject, {
    force: true,
    useUserContext: true,
  });
  return buildPanelResponse(result.state, result.settings);
});

resolver.define('rescanIssue', async (req): Promise<PanelStateResponse> => {
  const issueKey = resolveContextIssueKey(req.context);
  const projectKey = resolveContextProjectKey(req.context, issueKey);

  const result = await scanIssue(issueKey, projectKey, {
    force: true,
    useUserContext: true,
    preserveRovo: false,
  });
  return buildPanelResponse(result.state, result.settings);
});

resolver.define('removeDoc', async (req): Promise<PanelStateResponse> => {
  const issueKey = resolveContextIssueKey(req.context);
  const projectKey = resolveContextProjectKey(req.context, issueKey);
  const { pageId } = (req.payload ?? {}) as { pageId?: string };
  if (!pageId) {
    throw new Error('pageId is required');
  }

  const state = await removeIssueDoc(issueKey, projectKey, pageId);
  const settings = await getProjectSettings(state.projectKey);
  return buildPanelResponse(state, settings);
});

resolver.define('searchDocs', async (req): Promise<SearchDocsResponse> => {
  const projectKey = resolveContextProjectKey(req.context);
  const { query } = (req.payload ?? {}) as { query?: string };

  const settings = await getProjectSettings(projectKey);
  const candidates = await searchCandidatePages(settings, {
    query: query?.trim() || undefined,
    useUserContext: true,
    limit: 15,
  });

  return {
    candidates: candidates.map((c) => ({
      pageId: c.pageId,
      title: c.title,
      spaceKey: c.spaceKey,
      url: c.url,
      docType: classifyDocType(c.title, c.labels),
      lifecycleStatus: detectLifecycleStatus(c.title, c.labels, c.plainText).status,
      labels: c.labels,
    })),
  };
});

resolver.define('pinDoc', async (req): Promise<PanelStateResponse> => {
  const issueKey = resolveContextIssueKey(req.context);
  const projectKey = resolveContextProjectKey(req.context, issueKey);
  const { pageId } = (req.payload ?? {}) as { pageId?: string };
  if (!pageId) {
    throw new Error('pageId is required');
  }

  const state = await pinIssueDoc(issueKey, projectKey, pageId);
  const settings = await getProjectSettings(state.projectKey);
  return buildPanelResponse(state, settings);
});

resolver.define('toggleRule', async (req): Promise<PanelStateResponse> => {
  const issueKey = resolveContextIssueKey(req.context);
  const projectKey = resolveContextProjectKey(req.context, issueKey);
  const {
    pageId,
    ruleType,
    ruleText,
    enabled,
    reason,
    expiresInDays,
    createFollowUpTicket,
  } = (req.payload ?? {}) as {
    pageId?: string;
    ruleType?: 'MUST' | 'MUST_NOT';
    ruleText?: string;
    enabled?: boolean;
    reason?: string;
    expiresInDays?: number;
    createFollowUpTicket?: boolean;
  };
  if (!pageId || !ruleType || !ruleText || typeof enabled !== 'boolean') {
    throw new Error('pageId, ruleType, ruleText, and enabled are required');
  }

  const accountId = (req.context as PanelRequestContext | undefined)?.accountId;
  const displayName =
    !enabled && accountId ? await getJiraUserDisplayName(accountId) : undefined;

  const state = await toggleIssueRule(
    issueKey,
    projectKey,
    pageId,
    ruleType,
    ruleText,
    enabled,
    {
      reason,
      accountId,
      displayName,
      expiresInDays,
      createFollowUpTicket,
    }
  );
  const settings = await getProjectSettings(state.projectKey);
  return buildPanelResponse(state, settings);
});

resolver.define('dismissOutdatedDocs', async (req): Promise<PanelStateResponse> => {
  const issueKey = resolveContextIssueKey(req.context);
  const projectKey = resolveContextProjectKey(req.context, issueKey);

  const state = await dismissOutdatedDocs(issueKey, projectKey);
  const settings = await getProjectSettings(state.projectKey);
  return buildPanelResponse(state, settings);
});

resolver.define('addCustomRule', async (req): Promise<PanelStateResponse> => {
  const issueKey = resolveContextIssueKey(req.context);
  const projectKey = resolveContextProjectKey(req.context, issueKey);
  const { ruleType, text } = (req.payload ?? {}) as {
    ruleType?: 'MUST' | 'MUST_NOT';
    text?: string;
  };
  if (!ruleType || !text) {
    throw new Error('ruleType and text are required');
  }

  const state = await addCustomIssueRule(issueKey, projectKey, ruleType, text);
  const settings = await getProjectSettings(state.projectKey);
  return buildPanelResponse(state, settings);
});

resolver.define('toggleCustomRule', async (req): Promise<PanelStateResponse> => {
  const issueKey = resolveContextIssueKey(req.context);
  const projectKey = resolveContextProjectKey(req.context, issueKey);
  const { ruleId, enabled } = (req.payload ?? {}) as {
    ruleId?: string;
    enabled?: boolean;
  };
  if (!ruleId || typeof enabled !== 'boolean') {
    throw new Error('ruleId and enabled are required');
  }

  const state = await toggleCustomIssueRule(issueKey, projectKey, ruleId, enabled);
  const settings = await getProjectSettings(state.projectKey);
  return buildPanelResponse(state, settings);
});

resolver.define('deleteCustomRule', async (req): Promise<PanelStateResponse> => {
  const issueKey = resolveContextIssueKey(req.context);
  const projectKey = resolveContextProjectKey(req.context, issueKey);
  const { ruleId } = (req.payload ?? {}) as { ruleId?: string };
  if (!ruleId) {
    throw new Error('ruleId is required');
  }

  const state = await deleteCustomIssueRule(issueKey, projectKey, ruleId);
  const settings = await getProjectSettings(state.projectKey);
  return buildPanelResponse(state, settings);
});

resolver.define('resolveConflict', async (req): Promise<PanelStateResponse> => {
  const issueKey = resolveContextIssueKey(req.context);
  const projectKey = resolveContextProjectKey(req.context, issueKey);
  const { conflictId } = (req.payload ?? {}) as { conflictId?: string };
  if (!conflictId) {
    throw new Error('conflictId is required');
  }

  const state = await resolveIssueConflict(issueKey, projectKey, conflictId);
  const settings = await getProjectSettings(state.projectKey);
  return buildPanelResponse(state, settings);
});

resolver.define(
  'createDriftRemediation',
  async (req): Promise<CreateRemediationResponse> => {
    const issueKey = resolveContextIssueKey(req.context);
    const projectKey = resolveContextProjectKey(req.context, issueKey);
    const { pageId } = (req.payload ?? {}) as { pageId?: string };
    if (!pageId) {
      throw new Error('pageId is required');
    }
    return createRemediationForDrift(issueKey, projectKey, pageId);
  }
);

export const panelHandler = resolver.getDefinitions();
