import { getLatestPageVersions } from '../services/confluenceService';
import { markPageDriftAcrossStates } from '../services/hubService';
import { listAllIssueStates, saveIssueState } from '../services/kvsService';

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
  if (!Number.isFinite(newVersion) || newVersion <= 0) {
    try {
      const versions = await getLatestPageVersions([pageId]);
      newVersion = Number(versions[pageId] ?? 0);
    } catch (err) {
      console.warn(`Confluence trigger version fetch failed for ${pageId}:`, err);
      return;
    }
  }

  const updatedStates = markPageDriftAcrossStates(pageId, newVersion, states);
  for (const state of updatedStates) {
    await saveIssueState(state.issueKey, state);
  }
}
