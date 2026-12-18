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
  getBrowsableProjectKeys,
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

const BULK_RESYNC_CHUNK_SIZE = 5;
const BULK_RESYNC_DEADLINE_MS = 16_000;

export interface HubRequestContext {
  extension?: {
    project?: { key?: string };
  };
}

/**
 * Resolves the authorized project filter for Hub requests.
 * On jira:projectPage, the Forge extension project key is enforced and cannot be overridden.
 * On jira:globalPage, payloadProjectKey is only accepted if the caller can browse it (NFR-04).
 */
export function resolveScopedProjectKey(
  context: unknown,
  payloadProjectKey: string | undefined,
  browsableProjects: Set<string>
): { projectKey?: string; forbidden: boolean } {
  const contextProject = (context as HubRequestContext | undefined)?.extension?.project?.key
    ?.trim()
    .toUpperCase();
  if (contextProject) {
    return {
      projectKey: contextProject,
      forbidden: !browsableProjects.has(contextProject),
    };
  }

  const requested = payloadProjectKey?.trim().toUpperCase();
  if (!requested) {
    return { projectKey: undefined, forbidden: false };
  }

  if (!browsableProjects.has(requested)) {
    return { projectKey: requested, forbidden: true };
  }

  return { projectKey: requested, forbidden: false };
}

async function enrichAllStatesWithLiveVersions(
  states: IssueSpecState[],
  useUserContext = true
): Promise<IssueSpecState[]> {
  const uniqueIds = Array.from(
    new Set(states.flatMap((s) => s.docs.map((d) => d.pageId)))
  );
  if (uniqueIds.length === 0) {
    return states;
  }

  try {
    const versions = await getLatestPageVersions(uniqueIds.slice(0, 50), useUserContext);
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
          const page = await getPageById(pid, useUserContext);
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
      useUserContext: true,
      limit: 25,
    });
  } catch (err) {
    console.warn('Hub catalog fetch warning:', err);
    return [];
  }
}

async function buildEnrichedHubOverview(
  browsableProjects: Set<string>,
  projectKey?: string,
  forbidden = false
): Promise<HubOverviewResponse> {
  if (forbidden || browsableProjects.size === 0) {
    return buildHubOverview([], projectKey);
  }

  const allStates = await listAllIssueStates(100);
  const states = allStates.filter((s) =>
    browsableProjects.has(s.projectKey.toUpperCase())
  );
  const allIssueKeys = states.map((s) => s.issueKey);
  const targetRiskProject = projectKey?.trim().toUpperCase() || undefined;

  const [enriched, issueMetadata, catalogCandidates, rawRecentIssues] =
    await Promise.all([
      enrichAllStatesWithLiveVersions(states, true),
      getIssueMetadataByKeys(allIssueKeys, true),
      fetchCatalogForHub(states, projectKey),
      listRecentOpenProjectIssues(targetRiskProject, 30, true),
    ]);

  const recentProjectIssues = rawRecentIssues.filter((issue) =>
    browsableProjects.has(issue.projectKey.toUpperCase())
  );

  return buildHubOverview(enriched, projectKey, {
    issueMetadata,
    catalogCandidates,
    recentProjectIssues,
  });
}

resolver.define('getHubOverview', async (req): Promise<HubOverviewResponse> => {
  const { projectKey: payloadProject } = (req.payload ?? {}) as { projectKey?: string };
  const browsableProjects = await getBrowsableProjectKeys(true);
  const scoped = resolveScopedProjectKey(req.context, payloadProject, browsableProjects);
  return buildEnrichedHubOverview(browsableProjects, scoped.projectKey, scoped.forbidden);
});

resolver.define('resyncTicket', async (req): Promise<HubOverviewResponse> => {
  const { issueKey, projectKey: payloadProject } = (req.payload ?? {}) as {
    issueKey?: string;
    projectKey?: string;
  };
  if (!issueKey) {
    throw new Error('issueKey is required');
  }

  const browsableProjects = await getBrowsableProjectKeys(true);
  const scoped = resolveScopedProjectKey(req.context, payloadProject, browsableProjects);
  const issueProject = issueKey.trim().toUpperCase().split('-')[0];
  if (scoped.forbidden || !browsableProjects.has(issueProject)) {
    throw new Error(`You do not have permission to access ${issueKey}.`);
  }

  await scanIssue(issueKey, scoped.projectKey ?? issueProject, {
    force: true,
    useUserContext: true,
    preserveRovo: true,
  });

  return buildEnrichedHubOverview(browsableProjects, scoped.projectKey, scoped.forbidden);
});

resolver.define('resyncSpecTickets', async (req): Promise<HubOverviewResponse> => {
  const { pageId, projectKey: payloadProject } = (req.payload ?? {}) as {
    pageId?: string;
    projectKey?: string;
  };
  if (!pageId) {
    throw new Error('pageId is required');
  }

  const browsableProjects = await getBrowsableProjectKeys(true);
  const scoped = resolveScopedProjectKey(req.context, payloadProject, browsableProjects);
  if (scoped.forbidden) {
    throw new Error('You do not have permission to resync this project.');
  }

  const startedAt = Date.now();
  const states = (await listAllIssueStates(100)).filter((s) =>
    browsableProjects.has(s.projectKey.toUpperCase())
  );
  const affected = states
    .filter((s) => {
      if (scoped.projectKey && s.projectKey.toUpperCase() !== scoped.projectKey) {
        return false;
      }
      return s.docs.some((d) => d.pageId === String(pageId));
    })
    .slice(0, 15);

  for (let i = 0; i < affected.length; i += BULK_RESYNC_CHUNK_SIZE) {
    if (i > 0 && Date.now() - startedAt >= BULK_RESYNC_DEADLINE_MS) {
      break;
    }
    const batch = affected.slice(i, i + BULK_RESYNC_CHUNK_SIZE);
    await Promise.allSettled(
      batch.map((state) =>
        scanIssue(state.issueKey, state.projectKey, {
          force: true,
          useUserContext: true,
          preserveRovo: true,
        }).catch((err) => {
          console.warn(`Hub resync failed for ${state.issueKey}:`, err);
        })
      )
    );
  }

  return buildEnrichedHubOverview(browsableProjects, scoped.projectKey, scoped.forbidden);
});

resolver.define('resyncAllTickets', async (req): Promise<HubOverviewResponse> => {
  const { projectKey: payloadProject, offset: rawOffset } = (req.payload ?? {}) as {
    projectKey?: string;
    offset?: number;
  };
  const browsableProjects = await getBrowsableProjectKeys(true);
  const scoped = resolveScopedProjectKey(req.context, payloadProject, browsableProjects);
  if (scoped.forbidden) {
    throw new Error('You do not have permission to resync this project.');
  }

  const startedAt = Date.now();
  const normalizedProject = scoped.projectKey;
  const [allStates, recentIssues] = await Promise.all([
    listAllIssueStates(100),
    listRecentJiraIssueKeys(normalizedProject, 25, true),
  ]);

  const targetByKey = new Map<string, { issueKey: string; projectKey: string }>();
  for (const s of allStates) {
    const proj = s.projectKey.toUpperCase();
    if (!browsableProjects.has(proj)) {
      continue;
    }
    if (normalizedProject && proj !== normalizedProject) {
      continue;
    }
    targetByKey.set(s.issueKey.toUpperCase(), {
      issueKey: s.issueKey,
      projectKey: s.projectKey,
    });
  }
  for (const recent of recentIssues) {
    const proj = recent.projectKey.toUpperCase();
    if (!browsableProjects.has(proj)) {
      continue;
    }
    if (normalizedProject && proj !== normalizedProject) {
      continue;
    }
    const key = recent.issueKey.toUpperCase();
    if (!targetByKey.has(key)) {
      targetByKey.set(key, recent);
    }
  }

  const allTargets = Array.from(targetByKey.values());
  const startOffset =
    typeof rawOffset === 'number' && Number.isFinite(rawOffset) && rawOffset > 0
      ? Math.floor(rawOffset)
      : 0;
  let nextOffset = startOffset;

  while (nextOffset < allTargets.length) {
    if (nextOffset > startOffset && Date.now() - startedAt >= BULK_RESYNC_DEADLINE_MS) {
      break;
    }
    const batch = allTargets.slice(nextOffset, nextOffset + BULK_RESYNC_CHUNK_SIZE);
    await Promise.allSettled(
      batch.map((target) =>
        scanIssue(target.issueKey, target.projectKey, {
          force: true,
          useUserContext: true,
          preserveRovo: true,
        }).catch((err) => {
          console.warn(`Hub bulk resync failed for ${target.issueKey}:`, err);
        })
      )
    );
    nextOffset += batch.length;
  }

  const overview = await buildEnrichedHubOverview(
    browsableProjects,
    scoped.projectKey,
    scoped.forbidden
  );
  const remaining = Math.max(0, allTargets.length - nextOffset);
  if (allTargets.length > 0) {
    overview.resyncProgress = {
      processed: nextOffset,
      total: allTargets.length,
      remaining,
      nextOffset,
    };
  }
  return overview;
});

resolver.define(
  'dismissOutdatedAcrossProject',
  async (req): Promise<HubOverviewResponse> => {
    const { projectKey: payloadProject } = (req.payload ?? {}) as { projectKey?: string };
    const browsableProjects = await getBrowsableProjectKeys(true);
    const scoped = resolveScopedProjectKey(req.context, payloadProject, browsableProjects);
    if (scoped.forbidden) {
      throw new Error('You do not have permission to update this project.');
    }

    const normalizedProject = scoped.projectKey;
    const states = (await listAllIssueStates(100)).filter((s) =>
      browsableProjects.has(s.projectKey.toUpperCase())
    );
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

    return buildEnrichedHubOverview(browsableProjects, scoped.projectKey, scoped.forbidden);
  }
);

resolver.define(
  'createDriftRemediation',
  async (req): Promise<CreateRemediationResponse> => {
    const { issueKey, projectKey: payloadProject, pageId } = (req.payload ?? {}) as {
      issueKey?: string;
      projectKey?: string;
      pageId?: string;
    };
    if (!issueKey || !pageId) {
      throw new Error('issueKey and pageId are required');
    }

    const browsableProjects = await getBrowsableProjectKeys(true);
    const scoped = resolveScopedProjectKey(req.context, payloadProject, browsableProjects);
    const issueProject = issueKey.trim().toUpperCase().split('-')[0];
    if (scoped.forbidden || !browsableProjects.has(issueProject)) {
      throw new Error(`You do not have permission to remediate ${issueKey}.`);
    }

    return createRemediationForDrift(issueKey, scoped.projectKey ?? issueProject, pageId);
  }
);

resolver.define(
  'migrateSupersededSpec',
  async (
    req
  ): Promise<{ migration: MigrateSupersedeResponse; overview: HubOverviewResponse }> => {
    const { oldPageId, projectKey: payloadProject } = (req.payload ?? {}) as {
      oldPageId?: string;
      projectKey?: string;
    };
    if (!oldPageId) {
      throw new Error('oldPageId is required');
    }

    const browsableProjects = await getBrowsableProjectKeys(true);
    const scoped = resolveScopedProjectKey(req.context, payloadProject, browsableProjects);
    if (scoped.forbidden) {
      throw new Error('You do not have permission to migrate specs in this project.');
    }

    const migration = await migrateSupersededSpec(
      oldPageId,
      scoped.projectKey,
      browsableProjects
    );
    const overview = await buildEnrichedHubOverview(
      browsableProjects,
      scoped.projectKey,
      scoped.forbidden
    );
    return { migration, overview };
  }
);

export const hubHandler = resolver.getDefinitions();
