import Resolver from '@forge/resolver';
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
  seedDemoJiraTickets
} from '../services/decisions';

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

resolver.define('seedDemoTickets', async () => {
  return seedDemoJiraTickets();
});

export const handler = resolver.getDefinitions();
