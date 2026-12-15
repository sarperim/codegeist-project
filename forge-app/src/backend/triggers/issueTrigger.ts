import { scanIssue } from '../services/specOrchestrator';

interface JiraIssueEvent {
  issue?: {
    key?: string;
    fields?: {
      project?: {
        key?: string;
      };
    };
  };
}

/**
 * Handles avi:jira:created:issue and avi:jira:updated:issue events.
 * Uses sourceHash inside scanIssue() to prevent infinite update loops (NFR-03).
 */
export async function issueTriggerHandler(event: JiraIssueEvent): Promise<void> {
  const issueKey = event?.issue?.key;
  if (!issueKey) {
    console.warn('SpecGuard trigger received event without issue.key; skipping.');
    return;
  }

  const projectKey = event.issue?.fields?.project?.key ?? issueKey.split('-')[0];

  try {
    const result = await scanIssue(issueKey, projectKey, {
      force: false,
      useUserContext: false,
      preserveRovo: true,
    });

    if (result.skipped) {
      console.log(`SpecGuard trigger: ${issueKey} sourceHash unchanged; skipping.`);
    } else {
      console.log(
        `SpecGuard trigger: synced ${result.state.docs.length} docs for ${issueKey} via ${result.state.syncedTarget}.`
      );
    }
  } catch (err) {
    console.error(`SpecGuard trigger failed for ${issueKey}:`, err);
  }
}
