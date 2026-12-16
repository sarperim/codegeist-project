import Resolver from '@forge/resolver';
import { computeSpecDriftDiff } from '../../shared/rules';
import type {
  ConfluenceCandidate,
  CreateRemediationResponse,
  HubOverviewResponse,
  IssueSpecState,
  MigrateSupersedeResponse,
} from '../../shared/types';
import {
  getLatestPageVersions,
  getPageById,
  searchCandidatePages,
} from '../services/confluenceService';
import { buildHubOverview } from '../services/hubService';
import {
  getIssueMetadataByKeys,
  listRecentJiraIssueKeys,
  listRecentOpenProjectIssues,
} from '../services/jiraApiService';
import { getProjectSettings, listAllIssueStates } from '../services/kvsService';
import { extractRules } from '../services/scoringService';
import {
  createRemediationForDrift,
  dismissOutdatedDocs,
  migrateSupersededSpec,
  scanIssue,
} from '../services/specOrchestrator';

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
    const pageIdsNeedingDiff = new Set<string>();
    for (const s of states) {
      for (const d of s.docs) {
        const latestVer = versions[d.pageId] ?? d.latestPageVersion;
        if (
          latestVer &&
          d.pageVersion &&
          latestVer > d.pageVersion &&
          d.driftDiff?.toVersion !== latestVer
        ) {
          pageIdsNeedingDiff.add(d.pageId);
        }
      }
    }

    const rulesByPageId: Record<string, { mustRules: string[]; mustNotRules: string[] }> = {};
    if (pageIdsNeedingDiff.size > 0) {
      const targetIds = Array.from(pageIdsNeedingDiff).slice(0, 5);
      await Promise.allSettled(
        targetIds.map(async (pid) => {
          const page = await getPageById(pid, false);
          if (page) {
            rulesByPageId[pid] = extractRules(page.plainText, page.title);
          }
        })
      );
    }

    return states.map((s) => ({
      ...s,
      docs: s.docs.map((d) => {
        const latestVer = versions[d.pageId] ?? d.latestPageVersion;
        const rules = rulesByPageId[d.pageId];
        const driftDiff =
          rules && latestVer && d.pageVersion && latestVer > d.pageVersion
            ? computeSpecDriftDiff(d, rules, latestVer)
            : d.driftDiff;
        return {
          ...d,
          latestPageVersion: latestVer,
          driftDiff,
        };
      }),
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
  const allIssueKeys = states.map((s) => s.issueKey);
  const targetRiskProject =
    projectKey?.trim().toUpperCase() || states[0]?.projectKey?.toUpperCase();

  const [enriched, issueMetadata, catalogCandidates, recentProjectIssues] =
    await Promise.all([
      enrichAllStatesWithLiveVersions(states),
      getIssueMetadataByKeys(allIssueKeys),
      fetchCatalogForHub(states, projectKey),
      listRecentOpenProjectIssues(targetRiskProject, 30),
    ]);

  return buildHubOverview(enriched, projectKey, {
    issueMetadata,
    catalogCandidates,
    recentProjectIssues,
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
  const [states, recentIssues] = await Promise.all([
    listAllIssueStates(100),
    listRecentJiraIssueKeys(normalizedProject, 15),
  ]);

  const targetByKey = new Map<string, { issueKey: string; projectKey: string }>();
  for (const s of states) {
    if (normalizedProject && s.projectKey.toUpperCase() !== normalizedProject) {
      continue;
    }
    targetByKey.set(s.issueKey.toUpperCase(), {
      issueKey: s.issueKey,
      projectKey: s.projectKey,
    });
  }
  for (const recent of recentIssues) {
    const key = recent.issueKey.toUpperCase();
    if (!targetByKey.has(key)) {
      targetByKey.set(key, recent);
    }
  }

  const scoped = Array.from(targetByKey.values()).slice(0, 15);

  for (let i = 0; i < scoped.length; i += 5) {
    const batch = scoped.slice(i, i + 5);
    await Promise.allSettled(
      batch.map((target) =>
        scanIssue(target.issueKey, target.projectKey, {
          force: true,
          useUserContext: false,
          preserveRovo: true,
        }).catch((err) => {
          console.warn(`Hub bulk resync failed for ${target.issueKey}:`, err);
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

resolver.define(
  'migrateSupersededSpec',
  async (
    req
  ): Promise<{ migration: MigrateSupersedeResponse; overview: HubOverviewResponse }> => {
    const { oldPageId, projectKey } = (req.payload ?? {}) as {
      oldPageId?: string;
      projectKey?: string;
    };
    if (!oldPageId) {
      throw new Error('oldPageId is required');
    }
    const migration = await migrateSupersededSpec(oldPageId, projectKey);
    const overview = await buildEnrichedHubOverview(projectKey);
    return { migration, overview };
  }
);

export const hubHandler = resolver.getDefinitions();
