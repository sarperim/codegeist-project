import Resolver from '@forge/resolver';
import type { HubOverviewResponse, IssueSpecState } from '../../shared/types';
import { getLatestPageVersions } from '../services/confluenceService';
import { buildHubOverview } from '../services/hubService';
import { listAllIssueStates } from '../services/kvsService';
import { scanIssue } from '../services/specOrchestrator';

const resolver = new Resolver();

async function enrichAllStatesWithLiveVersions(
  states: IssueSpecState[]
): Promise<IssueSpecState[]> {
  const uniqueIds = Array.from(
    new Set(states.flatMap((s) => s.docs.map((d) => d.pageId)))
  );
  if (uniqueIds.length === 0) {
    return states;
  }

  try {
    const versions = await getLatestPageVersions(uniqueIds.slice(0, 50));
    return states.map((s) => ({
      ...s,
      docs: s.docs.map((d) => ({
        ...d,
        latestPageVersion: versions[d.pageId] ?? d.latestPageVersion,
      })),
    }));
  } catch (err) {
    console.warn('Hub live version enrichment warning:', err);
    return states;
  }
}

resolver.define('getHubOverview', async (req): Promise<HubOverviewResponse> => {
  const { projectKey } = (req.payload ?? {}) as { projectKey?: string };
  const states = await listAllIssueStates(100);
  const enriched = await enrichAllStatesWithLiveVersions(states);
  return buildHubOverview(enriched, projectKey);
});

resolver.define('resyncTicket', async (req): Promise<HubOverviewResponse> => {
  const { issueKey, projectKey } = (req.payload ?? {}) as {
    issueKey?: string;
    projectKey?: string;
  };
  if (!issueKey) {
    throw new Error('issueKey is required');
  }

  await scanIssue(issueKey, projectKey, {
    force: true,
    useUserContext: false,
    preserveRovo: true,
  });

  const states = await listAllIssueStates(100);
  const enriched = await enrichAllStatesWithLiveVersions(states);
  return buildHubOverview(enriched, projectKey);
});

resolver.define('resyncSpecTickets', async (req): Promise<HubOverviewResponse> => {
  const { pageId, projectKey } = (req.payload ?? {}) as {
    pageId?: string;
    projectKey?: string;
  };
  if (!pageId) {
    throw new Error('pageId is required');
  }

  const states = await listAllIssueStates(100);
  const affected = states
    .filter((s) => s.docs.some((d) => d.pageId === String(pageId)))
    .slice(0, 10);

  for (const state of affected) {
    try {
      await scanIssue(state.issueKey, state.projectKey, {
        force: true,
        useUserContext: false,
        preserveRovo: true,
      });
    } catch (err) {
      console.warn(`Hub resync failed for ${state.issueKey}:`, err);
    }
  }

  const refreshed = await listAllIssueStates(100);
  const enriched = await enrichAllStatesWithLiveVersions(refreshed);
  return buildHubOverview(enriched, projectKey);
});

export const hubHandler = resolver.getDefinitions();
