import Resolver from '@forge/resolver';
import { computeSpecDriftDiff } from '../../shared/rules';
import type {
  ConfluenceMacroResponse,
  MigrateSupersedeResponse,
} from '../../shared/types';
import { getLatestPageVersions, getPageById } from '../services/confluenceService';
import { buildConfluenceMacroStatus } from '../services/hubService';
import { getIssueMetadataByKeys } from '../services/jiraApiService';
import { listAllIssueStates } from '../services/kvsService';
import { extractRules } from '../services/scoringService';
import { migrateSupersededSpec } from '../services/specOrchestrator';

const resolver = new Resolver();

resolver.define('getMacroStatus', async (req): Promise<ConfluenceMacroResponse> => {
  const payload = (req.payload ?? {}) as { pageId?: string };
  const extContent = (req.context as { extension?: { content?: { id?: string } } } | undefined)
    ?.extension?.content;
  const pageId = String(payload.pageId ?? extContent?.id ?? '').trim();

  if (!pageId) {
    return {
      pageId: '',
      governedTickets: [],
    };
  }

  const states = await listAllIssueStates(100);
  const affectedKeys = states
    .filter((s) => s.docs.some((d) => d.pageId === pageId))
    .map((s) => s.issueKey);

  try {
    const [versions, issueMetadata] = await Promise.all([
      getLatestPageVersions([pageId]),
      getIssueMetadataByKeys(affectedKeys),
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
        const page = await getPageById(pageId, false).catch(() => undefined);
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
    const extContent = (
      req.context as { extension?: { content?: { id?: string } } } | undefined
    )?.extension?.content;
    const oldPageId = String(payload.oldPageId ?? extContent?.id ?? '').trim();
    if (!oldPageId) {
      throw new Error('oldPageId is required');
    }

    const migration = await migrateSupersededSpec(oldPageId);
    const states = await listAllIssueStates(100);
    const affectedKeys = states
      .filter((s) => s.docs.some((d) => d.pageId === oldPageId))
      .map((s) => s.issueKey);
    const issueMetadata = await getIssueMetadataByKeys(affectedKeys);
    const macro = buildConfluenceMacroStatus(oldPageId, states, issueMetadata);
    return { migration, macro };
  }
);

export const macroHandler = resolver.getDefinitions();
