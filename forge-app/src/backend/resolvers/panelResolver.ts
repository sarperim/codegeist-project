import Resolver from '@forge/resolver';
import type { PanelStateResponse, SearchDocsResponse } from '../../shared/types';
import { searchCandidatePages } from '../services/confluenceService';
import { getIssueState, getProjectSettings } from '../services/kvsService';
import { classifyDocType, detectLifecycleStatus } from '../services/scoringService';
import { pinIssueDoc, removeIssueDoc, scanIssue } from '../services/specOrchestrator';

const resolver = new Resolver();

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
    const settings = await getProjectSettings(resolvedProject);
    return { state: existing, settings };
  }

  // Lazy initial scan on first panel open
  const result = await scanIssue(issueKey, resolvedProject, {
    force: true,
    useUserContext: false,
  });
  return { state: result.state, settings: result.settings };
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
  return { state: result.state, settings: result.settings };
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
  return { state, settings };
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
  return { state, settings };
});

export const panelHandler = resolver.getDefinitions();
