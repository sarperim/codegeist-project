import Resolver from '@forge/resolver';
import { computeSpecDriftDiff } from '../../shared/rules';
import type {
  ConfluenceMacroResponse,
  MigrateSupersedeResponse,
} from '../../shared/types';
import { getLatestPageVersions, getPageById } from '../services/confluenceService';
import { buildConfluenceMacroStatus } from '../services/hubService';
import {
  getBrowsableProjectKeys,
  getIssueMetadataByKeys,
} from '../services/jiraApiService';
import { listAllIssueStates } from '../services/kvsService';
import { extractRules } from '../services/scoringService';
import { migrateSupersededSpec } from '../services/specOrchestrator';

const resolver = new Resolver();

function resolveMacroPageId(context: unknown, payloadPageId?: string): string {
  const extContent = (
    context as { extension?: { content?: { id?: string } } } | undefined
  )?.extension?.content;
  return String(extContent?.id ?? payloadPageId ?? '').trim();
}

resolver.define('getMacroStatus', async (req): Promise<ConfluenceMacroResponse> => {
  const payload = (req.payload ?? {}) as { pageId?: string };
  const pageId = resolveMacroPageId(req.context, payload.pageId);

  if (!pageId) {
    return {
      pageId: '',
      governedTickets: [],
    };
  }

  const [allStates, browsableProjects] = await Promise.all([
    listAllIssueStates(100),
    getBrowsableProjectKeys(true),
  ]);
  const states = allStates.filter((s) =>
    browsableProjects.has(s.projectKey.toUpperCase())
  );
  const affectedKeys = states
    .filter((s) => s.docs.some((d) => d.pageId === pageId))
    .map((s) => s.issueKey);

  try {
    const [versions, issueMetadata] = await Promise.all([
      getLatestPageVersions([pageId], true),
      getIssueMetadataByKeys(affectedKeys, true),
    ]);
    const liveVersion = versions[pageId];
    let updatedRules: { mustRules: string[]; mustNotRules: string[] } | undefined;

    if (liveVersion) {
      const needsDiff = states.some((s) =>
        s.docs.some(
          (d) =>
            d.pageId === pageId &&
            d.pageVersion &&
            liveVersion > d.pageVersion &&
            d.driftDiff?.toVersion !== liveVersion
        )
      );
      if (needsDiff) {
        const page = await getPageById(pageId, true).catch(() => undefined);
        if (page) {
          updatedRules = extractRules(page.plainText, page.title);
        }
      }

      const enriched = states.map((s) => ({
        ...s,
        docs: s.docs.map((d) => {
          if (d.pageId !== pageId) return d;
          const driftDiff =
            updatedRules && d.pageVersion && liveVersion > d.pageVersion
              ? computeSpecDriftDiff(d, updatedRules, liveVersion)
              : d.driftDiff;
          return {
            ...d,
            latestPageVersion: liveVersion,
            driftDiff,
          };
        }),
      }));
      return buildConfluenceMacroStatus(pageId, enriched, issueMetadata);
    }

    return buildConfluenceMacroStatus(pageId, states, issueMetadata);
  } catch (err) {
    console.warn('Macro live version check warning:', err);
  }

  return buildConfluenceMacroStatus(pageId, states);
});

resolver.define(
  'migrateSupersededSpec',
  async (
    req
  ): Promise<{ migration: MigrateSupersedeResponse; macro: ConfluenceMacroResponse }> => {
    const payload = (req.payload ?? {}) as { oldPageId?: string };
    const oldPageId = resolveMacroPageId(req.context, payload.oldPageId);
    if (!oldPageId) {
      throw new Error('oldPageId is required');
    }

    const browsableProjects = await getBrowsableProjectKeys(true);
    const migration = await migrateSupersededSpec(oldPageId, undefined, browsableProjects);
    const allStates = await listAllIssueStates(100);
    const states = allStates.filter((s) =>
      browsableProjects.has(s.projectKey.toUpperCase())
    );
    const affectedKeys = states
      .filter((s) => s.docs.some((d) => d.pageId === oldPageId))
      .map((s) => s.issueKey);
    const issueMetadata = await getIssueMetadataByKeys(affectedKeys, true);
    const macro = buildConfluenceMacroStatus(oldPageId, states, issueMetadata);
    return { migration, macro };
  }
);

export const macroHandler = resolver.getDefinitions();
