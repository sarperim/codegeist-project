import Resolver from '@forge/resolver';
import type {
  ConfluenceCandidate,
  HubOverviewResponse,
  IssueSpecState,
} from '../../shared/types';
import {
  getLatestPageVersions,
  searchCandidatePages,
} from '../services/confluenceService';
import { buildHubOverview } from '../services/hubService';
import { getIssueSummariesByKeys } from '../services/jiraApiService';
import { getProjectSettings, listAllIssueStates } from '../services/kvsService';
import { dismissOutdatedDocs, scanIssue } from '../services/specOrchestrator';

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

async function fetchCatalogForHub(
  states: IssueSpecState[],
  projectKey?: string
): Promise<ConfluenceCandidate[]> {
  const targetProject =
    projectKey?.trim().toUpperCase() || states[0]?.projectKey?.toUpperCase();
  if (!targetProject) {
    return [];
  }
  try {
    const settings = await getProjectSettings(targetProject);
    if (settings.spaces.length === 0) {
      return [];
    }
    return await searchCandidatePages(settings, {
      useUserContext: false,
      limit: 25,
    });
  } catch (err) {
    console.warn('Hub catalog fetch warning:', err);
    return [];
  }
}

async function buildEnrichedHubOverview(
  projectKey?: string
): Promise<HubOverviewResponse> {
  const states = await listAllIssueStates(100);
  const missingSummaryKeys = states
    .filter((s) => !s.issueSummary)
    .map((s) => s.issueKey);

  const [enriched, issueSummaries, catalogCandidates] = await Promise.all([
    enrichAllStatesWithLiveVersions(states),
    getIssueSummariesByKeys(missingSummaryKeys),
    fetchCatalogForHub(states, projectKey),
  ]);

  return buildHubOverview(enriched, projectKey, {
    issueSummaries,
    catalogCandidates,
  });
}

resolver.define('getHubOverview', async (req): Promise<HubOverviewResponse> => {
  const { projectKey } = (req.payload ?? {}) as { projectKey?: string };
  return buildEnrichedHubOverview(projectKey);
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

  return buildEnrichedHubOverview(projectKey);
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

  await Promise.allSettled(
    affected.map((state) =>
      scanIssue(state.issueKey, state.projectKey, {
        force: true,
        useUserContext: false,
        preserveRovo: true,
      }).catch((err) => {
        console.warn(`Hub resync failed for ${state.issueKey}:`, err);
      })
    )
  );

  return buildEnrichedHubOverview(projectKey);
});

resolver.define('resyncAllTickets', async (req): Promise<HubOverviewResponse> => {
  const { projectKey } = (req.payload ?? {}) as { projectKey?: string };
  const normalizedProject = projectKey?.trim().toUpperCase();
  const states = await listAllIssueStates(100);
  const scoped = (
    normalizedProject
      ? states.filter((s) => s.projectKey.toUpperCase() === normalizedProject)
      : states
  ).slice(0, 15);

  for (let i = 0; i < scoped.length; i += 5) {
    const batch = scoped.slice(i, i + 5);
    await Promise.allSettled(
      batch.map((state) =>
        scanIssue(state.issueKey, state.projectKey, {
          force: true,
          useUserContext: false,
          preserveRovo: true,
        }).catch((err) => {
          console.warn(`Hub bulk resync failed for ${state.issueKey}:`, err);
        })
      )
    );
  }

  return buildEnrichedHubOverview(projectKey);
});

resolver.define(
  'dismissOutdatedAcrossProject',
  async (req): Promise<HubOverviewResponse> => {
    const { projectKey } = (req.payload ?? {}) as { projectKey?: string };
    const normalizedProject = projectKey?.trim().toUpperCase();
    const states = await listAllIssueStates(100);
    const affected = states.filter((s) => {
      if (normalizedProject && s.projectKey.toUpperCase() !== normalizedProject) {
        return false;
      }
      return s.docs.some(
        (d) =>
          d.lifecycleStatus === 'DEPRECATED' || d.lifecycleStatus === 'SUPERSEDED'
      );
    });

    await Promise.allSettled(
      affected.map((state) =>
        dismissOutdatedDocs(state.issueKey, state.projectKey).catch((err) => {
          console.warn(
            `Dismiss outdated failed for ${state.issueKey}:`,
            err
          );
        })
      )
    );

    return buildEnrichedHubOverview(projectKey);
  }
);

export const hubHandler = resolver.getDefinitions();
