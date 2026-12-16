import { SPECGUARD_ISSUE_PROPERTY_KEY } from '../../shared/constants';
import { buildSpecGuardEntityProperty } from '../../shared/rules';
import { getLatestPageVersions, getPageById } from '../services/confluenceService';
import { markPageDriftAcrossStates } from '../services/hubService';
import { setIssueEntityProperty } from '../services/jiraApiService';
import { listAllIssueStates, saveIssueState } from '../services/kvsService';
import { extractRules } from '../services/scoringService';

interface ConfluencePageEvent {
  eventType?: string;
  content?: {
    id?: string | number;
    version?: { number?: number };
  };
  page?: {
    id?: string | number;
    version?: { number?: number };
  };
}

/**
 * Listens to avi:confluence:updated:page events and proactively marks Spec Drift
 * on any governed Jira tickets referencing the updated Confluence page.
 */
export async function confluenceTriggerHandler(
  event: ConfluencePageEvent
): Promise<void> {
  const pageId = String(event?.content?.id ?? event?.page?.id ?? '').trim();
  if (!pageId) {
    return;
  }

  const states = await listAllIssueStates(100);
  const hasAffectedTickets = states.some((s) =>
    s.docs.some((d) => d.pageId === pageId)
  );
  if (!hasAffectedTickets) {
    return;
  }

  let newVersion = Number(
    event?.content?.version?.number ?? event?.page?.version?.number ?? 0
  );
  let updatedRules: { mustRules: string[]; mustNotRules: string[] } | undefined;

  try {
    const page = await getPageById(pageId, false);
    if (page) {
      if (page.pageVersion && page.pageVersion > newVersion) {
        newVersion = page.pageVersion;
      }
      updatedRules = extractRules(page.plainText, page.title);
    }
  } catch (err) {
    console.warn(`Confluence trigger page fetch failed for ${pageId}:`, err);
  }

  if (!Number.isFinite(newVersion) || newVersion <= 0) {
    try {
      const versions = await getLatestPageVersions([pageId]);
      newVersion = Number(versions[pageId] ?? 0);
    } catch (err) {
      console.warn(`Confluence trigger version fetch failed for ${pageId}:`, err);
      return;
    }
  }

  const updatedStates = markPageDriftAcrossStates(
    pageId,
    newVersion,
    states,
    updatedRules
  );
  for (const state of updatedStates) {
    const saved = await saveIssueState(state.issueKey, state);
    await setIssueEntityProperty(
      saved.issueKey,
      SPECGUARD_ISSUE_PROPERTY_KEY,
      buildSpecGuardEntityProperty(saved)
    );
  }
}
