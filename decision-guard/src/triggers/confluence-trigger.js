import { getConfluencePageLabels } from '../services/confluence';
import { importConfluencePage, syncAllBoardTickets, logAuditEvent } from '../services/decisions';
import { Queue } from '@forge/events';

const syncQueue = new Queue({ key: 'decision-sync-queue' });

export async function onConfluencePageEvent(event) {
  const pageId = event?.content?.id || event?.page?.id;
  const title = event?.content?.title || event?.page?.title || '';
  console.log('[DecisionGuard] Confluence page trigger fired:', event?.eventType, pageId, title);
  if (!pageId || title === 'DecisionGuard Specs') return;

  try {
    const labels = await getConfluencePageLabels(pageId);
    const isDecisionPage =
      labels.includes('decision-guard') ||
      labels.includes('adr') ||
      /^(ADR|SEC|BR|API)-\d+/i.test(title);

    if (!isDecisionPage) {
      return;
    }

    // Avoid infinite echo if DecisionGuard just published this page itself
    const res = await importConfluencePage(pageId, 'AUTO');
    if (res && !res.error) {
      await logAuditEvent({
        source: 'Confluence Trigger',
        tool: 'confluence-page-sync',
        status: 'SYNCED',
        decisionIds: (res.imported || []).map((d) => d.id),
        summary: `Auto-ingested Confluence page "${title}" and queued Jira board spec sync.`
      });
      await syncQueue.push({ body: { action: 'sync-board' } });
    }
  } catch (err) {
    console.error('[DecisionGuard] onConfluencePageEvent error:', err);
  }
}
