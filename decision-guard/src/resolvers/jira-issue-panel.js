import Resolver from '@forge/resolver';
import {
  getDecisions,
  getLinkedDecisionIds,
  linkDecisionToIssue,
  unlinkDecisionFromIssue,
  setLinkedDecisionIds,
  fetchJiraIssue,
  analyzeIssueContext,
  seedSampleDecisions
} from '../services/decisions';

const resolver = new Resolver();

async function buildIssueContextResponse(issueKey) {
  let decisions = await getDecisions();
  const linkedIds = await getLinkedDecisionIds(issueKey);
  const issue = await fetchJiraIssue(issueKey);
  const analysis = analyzeIssueContext(issue, decisions, linkedIds);
  return {
    ...analysis,
    allDecisions: decisions
  };
}

resolver.define('getIssueContext', async ({ context }) => {
  const issueKey = context?.extension?.issue?.key;
  if (!issueKey) {
    return { error: 'Issue key not found in context.' };
  }
  return buildIssueContextResponse(issueKey);
});

resolver.define('linkDecision', async ({ context, payload }) => {
  const issueKey = context?.extension?.issue?.key;
  await linkDecisionToIssue(issueKey, payload.decisionId);
  return buildIssueContextResponse(issueKey);
});

resolver.define('unlinkDecision', async ({ context, payload }) => {
  const issueKey = context?.extension?.issue?.key;
  await unlinkDecisionFromIssue(issueKey, payload.decisionId);
  return buildIssueContextResponse(issueKey);
});

resolver.define('autoLinkSuggested', async ({ context, payload }) => {
  const issueKey = context?.extension?.issue?.key;
  const current = await getLinkedDecisionIds(issueKey);
  const incoming = Array.isArray(payload?.decisionIds) ? payload.decisionIds : [];
  await setLinkedDecisionIds(issueKey, [...current, ...incoming]);
  return buildIssueContextResponse(issueKey);
});

resolver.define('seedSamples', async ({ context }) => {
  const issueKey = context?.extension?.issue?.key;
  await seedSampleDecisions();
  return buildIssueContextResponse(issueKey);
});

export const handler = resolver.getDefinitions();
