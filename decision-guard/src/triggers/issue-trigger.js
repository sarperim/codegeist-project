import { enforceSpecsOnIssue } from '../services/decisions';

export async function onIssueEvent(event) {
  const issueKey = event?.issue?.key;
  console.log('[DecisionGuard] Jira issue trigger fired:', event?.eventType, issueKey);
  if (!issueKey) return;

  try {
    await enforceSpecsOnIssue(issueKey);
  } catch (err) {
    console.error(`[DecisionGuard] onIssueEvent error for ${issueKey}:`, err);
  }
}
