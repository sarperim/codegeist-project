import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import {
  getDecisions,
  getLinkedDecisionIds,
  setLinkedDecisionIds,
  fetchJiraIssue,
  analyzeIssueWithAI,
  logAuditEvent,
  syncIssueLabels
} from '../services/decisions';

function buildConflictCommentAdf(issueKey, conflicts, autoLinkedIds) {
  const content = [
    {
      type: 'heading',
      attrs: { level: 3 },
      content: [
        {
          type: 'text',
          text: 'DecisionGuard Alert: Architecture / Business Rule Conflict Detected'
        }
      ]
    },
    {
      type: 'paragraph',
      content: [
        {
          type: 'text',
          text: `DecisionGuard automatically analyzed ${issueKey} and detected ${conflicts.length} conflict(s) with your team's Active decisions:`
        }
      ]
    },
    {
      type: 'bulletList',
      content: conflicts.map((c) => ({
        type: 'listItem',
        content: [
          {
            type: 'paragraph',
            content: [
              { type: 'text', text: `${c.decisionId} (${c.category}): `, marks: [{ type: 'strong' }] },
              { type: 'text', text: `${c.reason} ` },
              { type: 'text', text: `Required fix: ${c.requiredFix}`, marks: [{ type: 'em' }] }
            ]
          }
        ]
      }))
    }
  ];

  if (autoLinkedIds.length > 0) {
    content.push({
      type: 'paragraph',
      content: [
        {
          type: 'text',
          text: `Auto-linked governing decisions for AI/MCP agents: ${autoLinkedIds.join(', ')}. Open the "DecisionGuard Context" panel or ask "DecisionGuard Architect" in Rovo for details.`
        }
      ]
    });
  }

  return {
    type: 'doc',
    version: 1,
    content
  };
}

export async function onIssueEvent(event) {
  const issueKey = event?.issue?.key;
  if (!issueKey) return;

  const decisions = await getDecisions();
  if (decisions.length === 0) return;

  const currentLinked = await getLinkedDecisionIds(issueKey);
  const issue = await fetchJiraIssue(issueKey);
  const analysis = await analyzeIssueWithAI(issue, decisions, currentLinked);

  const newlyMatchedIds = [
    ...analysis.suggestedDecisions.map((s) => s.decision.id),
    ...analysis.conflicts.map((c) => c.decisionId)
  ];

  const mergedLinks = Array.from(new Set([...currentLinked, ...newlyMatchedIds]));
  if (mergedLinks.length !== currentLinked.length) {
    await setLinkedDecisionIds(issueKey, mergedLinks);
    await logAuditEvent({
      source: 'Auto-Trigger',
      tool: 'issue-created-trigger',
      issueKey,
      status: analysis.conflicts.length > 0 ? 'BLOCKED' : 'PASS',
      decisionIds: mergedLinks,
      summary:
        analysis.conflicts.length > 0
          ? `Auto-linked ${mergedLinks.length} decision(s) & flagged ${analysis.conflicts.length} conflict(s) on ${issueKey}.`
          : `Auto-linked ${mergedLinks.length} active decision(s) to ${issueKey}.`
    });
  }

  // Automatically sync Kanban board labels (decision-conflict / decision-guarded)
  await syncIssueLabels(
    issueKey,
    issue.labels,
    analysis.conflicts.length > 0,
    mergedLinks.length > 0
  );

  // Post an automatic Jira comment if new conflicts were found (deduped per conflict fingerprint)
  if (analysis.conflicts.length > 0) {
    const fingerprint = analysis.conflicts
      .map((c) => `${c.decisionId}:${c.triggeredTerms.join(',')}`)
      .sort()
      .join('|');
    const cacheKey = `conflict-comment:${issueKey}`;
    const lastFingerprint = await kvs.get(cacheKey);

    if (lastFingerprint !== fingerprint) {
      try {
        const res = await api
          .asApp()
          .requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
            method: 'POST',
            headers: {
              Accept: 'application/json',
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({
              body: buildConflictCommentAdf(issueKey, analysis.conflicts, mergedLinks)
            })
          });
        if (res.ok) {
          await kvs.set(cacheKey, fingerprint);
        } else {
          console.error('Failed to post conflict comment:', res.status);
        }
      } catch (err) {
        console.error('Error posting conflict comment:', err);
      }
    }
  }
}
