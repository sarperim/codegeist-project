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
  const { issueKey, projectKey } = (req.payload ?? {}) as {
    issueKey?: string;
    projectKey?: string;
  };
  if (!issueKey) {
    throw new Error('issueKey is required');
  }

  const resolvedProject = (projectKey ?? issueKey.split('-')[0]).toUpperCase();
  const existing = await getIssueState(issueKey);
  if (existing) {
    const [settings, enriched] = await Promise.all([
      getProjectSettings(resolvedProject),
      enrichStaleVersions(existing, { fetchStatus: true, computeDiffs: true }),
    ]);
    return buildPanelResponse(enriched, settings);
  }

  const result = await scanIssue(issueKey, resolvedProject, {
    force: true,
    useUserContext: false,
  });
  return buildPanelResponse(result.state, result.settings);
});

resolver.define('rescanIssue', async (req): Promise<PanelStateResponse> => {
  const { issueKey, projectKey } = (req.payload ?? {}) as {
    issueKey?: string;
    projectKey?: string;
  };
  if (!issueKey) {
    throw new Error('issueKey is required');
  }

  const result = await scanIssue(issueKey, projectKey, {
    force: true,
    useUserContext: false,
    preserveRovo: false,
  });
  return buildPanelResponse(result.state, result.settings);
});

resolver.define('removeDoc', async (req): Promise<PanelStateResponse> => {
  const { issueKey, projectKey, pageId } = (req.payload ?? {}) as {
    issueKey?: string;
    projectKey?: string;
    pageId?: string;
  };
  if (!issueKey || !pageId) {
    throw new Error('issueKey and pageId are required');
  }

  const state = await removeIssueDoc(issueKey, projectKey, pageId);
  const settings = await getProjectSettings(state.projectKey);
  return buildPanelResponse(state, settings);
});

resolver.define('searchDocs', async (req): Promise<SearchDocsResponse> => {
  const { projectKey, query } = (req.payload ?? {}) as {
    projectKey?: string;
    query?: string;
  };
  if (!projectKey) {
    throw new Error('projectKey is required');
  }

  const settings = await getProjectSettings(projectKey);
  const candidates = await searchCandidatePages(settings, {
    query: query?.trim() || undefined,
    useUserContext: false,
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
  const { issueKey, projectKey, pageId } = (req.payload ?? {}) as {
    issueKey?: string;
    projectKey?: string;
    pageId?: string;
  };
  if (!issueKey || !pageId) {
    throw new Error('issueKey and pageId are required');
  }

  const state = await pinIssueDoc(issueKey, projectKey, pageId);
  const settings = await getProjectSettings(state.projectKey);
  return buildPanelResponse(state, settings);
});

resolver.define('toggleRule', async (req): Promise<PanelStateResponse> => {
  const {
    issueKey,
    projectKey,
    pageId,
    ruleType,
    ruleText,
    enabled,
    reason,
    expiresInDays,
    createFollowUpTicket,
  } = (req.payload ?? {}) as {
    issueKey?: string;
    projectKey?: string;
    pageId?: string;
    ruleType?: 'MUST' | 'MUST_NOT';
    ruleText?: string;
    enabled?: boolean;
    reason?: string;
    expiresInDays?: number;
    createFollowUpTicket?: boolean;
  };
  if (!issueKey || !pageId || !ruleType || !ruleText || typeof enabled !== 'boolean') {
    throw new Error('issueKey, pageId, ruleType, ruleText, and enabled are required');
  }

  const accountId = (req.context as { accountId?: string } | undefined)?.accountId;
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
  const { issueKey, projectKey } = (req.payload ?? {}) as {
    issueKey?: string;
    projectKey?: string;
  };
  if (!issueKey) {
    throw new Error('issueKey is required');
  }

  const state = await dismissOutdatedDocs(issueKey, projectKey);
  const settings = await getProjectSettings(state.projectKey);
  return buildPanelResponse(state, settings);
});

resolver.define('addCustomRule', async (req): Promise<PanelStateResponse> => {
  const { issueKey, projectKey, ruleType, text } = (req.payload ?? {}) as {
    issueKey?: string;
    projectKey?: string;
    ruleType?: 'MUST' | 'MUST_NOT';
    text?: string;
  };
  if (!issueKey || !ruleType || !text) {
    throw new Error('issueKey, ruleType, and text are required');
  }

  const state = await addCustomIssueRule(issueKey, projectKey, ruleType, text);
  const settings = await getProjectSettings(state.projectKey);
  return buildPanelResponse(state, settings);
});

resolver.define('toggleCustomRule', async (req): Promise<PanelStateResponse> => {
  const { issueKey, projectKey, ruleId, enabled } = (req.payload ?? {}) as {
    issueKey?: string;
    projectKey?: string;
    ruleId?: string;
    enabled?: boolean;
  };
  if (!issueKey || !ruleId || typeof enabled !== 'boolean') {
    throw new Error('issueKey, ruleId, and enabled are required');
  }

  const state = await toggleCustomIssueRule(issueKey, projectKey, ruleId, enabled);
  const settings = await getProjectSettings(state.projectKey);
  return buildPanelResponse(state, settings);
});

resolver.define('deleteCustomRule', async (req): Promise<PanelStateResponse> => {
  const { issueKey, projectKey, ruleId } = (req.payload ?? {}) as {
    issueKey?: string;
    projectKey?: string;
    ruleId?: string;
  };
  if (!issueKey || !ruleId) {
    throw new Error('issueKey and ruleId are required');
  }

  const state = await deleteCustomIssueRule(issueKey, projectKey, ruleId);
  const settings = await getProjectSettings(state.projectKey);
  return buildPanelResponse(state, settings);
});

resolver.define('resolveConflict', async (req): Promise<PanelStateResponse> => {
  const { issueKey, projectKey, conflictId } = (req.payload ?? {}) as {
    issueKey?: string;
    projectKey?: string;
    conflictId?: string;
  };
  if (!issueKey || !conflictId) {
    throw new Error('issueKey and conflictId are required');
  }

  const state = await resolveIssueConflict(issueKey, projectKey, conflictId);
  const settings = await getProjectSettings(state.projectKey);
  return buildPanelResponse(state, settings);
});

resolver.define(
  'createDriftRemediation',
  async (req): Promise<CreateRemediationResponse> => {
    const { issueKey, projectKey, pageId } = (req.payload ?? {}) as {
      issueKey?: string;
      projectKey?: string;
      pageId?: string;
    };
    if (!issueKey || !pageId) {
      throw new Error('issueKey and pageId are required');
    }
    return createRemediationForDrift(issueKey, projectKey, pageId);
  }
);

export const panelHandler = resolver.getDefinitions();
