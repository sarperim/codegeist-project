import Resolver from '@forge/resolver';
import { getDecisions, getDashboardMetrics } from './services/decisions';

const resolver = new Resolver();

resolver.define('getMacroData', async ({ context }) => {
  const pageId = context?.extension?.content?.id || null;
  const decisions = await getDecisions();
  const dashboard = await getDashboardMetrics();

  const matched = pageId
    ? decisions.find((d) => String(d.confluencePageId) === String(pageId))
    : null;

  const target = matched || decisions[0] || null;
  const issues = (dashboard?.issueOverview || []).filter(
    (iss) =>
      target &&
      ((iss.linkedIds || []).includes(target.id) ||
        (iss.conflicts || []).includes(target.id))
  );
  const blast =
    target && dashboard?.graphAnalysis?.blastRadiusByDecision
      ? dashboard.graphAnalysis.blastRadiusByDecision[target.id]
      : null;

  return {
    pageId,
    decision: target,
    affectedIssues: issues,
    blastRadius: blast,
    complianceScore: dashboard?.complianceScore ?? 100
  };
});

export const handler = resolver.getDefinitions();
