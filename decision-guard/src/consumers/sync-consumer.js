import {
  publishAllDecisionsToConfluence,
  syncAllBoardTickets
} from '../services/decisions';

export async function processSyncJob(event) {
  const payload = event?.body || event || {};
  console.log('[DecisionGuard] Background sync consumer started:', payload.action);

  try {
    if (payload.action === 'publish-and-sync') {
      await publishAllDecisionsToConfluence();
      await syncAllBoardTickets();
    } else if (payload.action === 'publish-confluence') {
      await publishAllDecisionsToConfluence();
    } else if (payload.action === 'sync-board') {
      await syncAllBoardTickets();
    }
  } catch (err) {
    console.error('[DecisionGuard] Background sync consumer error:', err);
  }
}
