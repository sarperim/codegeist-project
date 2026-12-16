import Resolver from '@forge/resolver';
import { Queue } from '@forge/events';
import {
  getDecisions,
  createDecision,
  updateDecision,
  toggleDecisionStatus,
  deleteDecision,
  seedSampleDecisions,
  importMarkdownDecisions,
  saveUploadedDoc,
  supersedeAndMigrate,
  undoMigration,
  getDashboardMetrics,
  listConfluencePages,
  importConfluencePage,
  seedDemoJiraTickets,
  publishAllDecisionsToConfluence,
  syncAllBoardTickets,
  getAppSettings,
  saveAppSettings
} from '../services/decisions';

import { handleArchitectChat } from '../services/chat';

const syncQueue = new Queue({ key: 'decision-sync-queue' });

const resolver = new Resolver();

resolver.define('getDecisions', async () => {
  const decisions = await getDecisions();
  return { decisions };
});

resolver.define('getDashboard', async () => {
  return getDashboardMetrics();
});

resolver.define('createDecision', async ({ payload }) => {
  const created = await createDecision(payload);
  const decisions = await getDecisions();
  return { created, decisions };
});

resolver.define('updateDecision', async ({ payload }) => {
  return updateDecision(payload?.id, payload || {});
});

resolver.define('importMarkdown', async ({ payload }) => {
  return importMarkdownDecisions(payload || {});
});

resolver.define('stageUploadedDoc', async ({ payload }) => {
  return saveUploadedDoc(payload?.name, payload?.content);
});

resolver.define('toggleStatus', async ({ payload }) => {
  const decisions = await toggleDecisionStatus(payload.id);
  return { decisions };
});

resolver.define('supersedeAndMigrate', async ({ payload }) => {
  return supersedeAndMigrate(payload?.oldDecisionId, payload?.replacementDecisionId);
});

resolver.define('undoMigration', async ({ payload }) => {
  return undoMigration(payload?.migrationId);
});

resolver.define('deleteDecision', async ({ payload }) => {
  const decisions = await deleteDecision(payload.id);
  return { decisions };
});

resolver.define('seedSamples', async () => {
  const decisions = await seedSampleDecisions();
  return { decisions };
});

resolver.define('listConfluencePages', async () => {
  return listConfluencePages();
});

resolver.define('importConfluencePage', async ({ payload }) => {
  return importConfluencePage(payload?.pageId, payload?.defaultCategory || 'AUTO');
});

resolver.define('seedDemoTickets', async ({ context }) => {
  const projectKey = context?.extension?.project?.key || null;
  return seedDemoJiraTickets(projectKey);
});

resolver.define('syncConfluenceAndJira', async () => {
  try {
    await syncQueue.push({ body: { action: 'publish-and-sync' } });
    return { queued: true };
  } catch (err) {
    const pub = await publishAllDecisionsToConfluence();
    const sync = await syncAllBoardTickets(pub.decisions);
    return { queued: false, publishedCount: pub.publishedCount, sync };
  }
});

resolver.define('getSettings', async () => {
  return getAppSettings();
});

resolver.define('saveSettings', async ({ payload }) => {
  return saveAppSettings(payload || {});
});

resolver.define('chatWithArchitect', async ({ payload }) => {
  return handleArchitectChat(payload || {});
});

export const handler = resolver.getDefinitions();
