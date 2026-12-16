import type { HubOverviewResponse } from './types';

/**
 * Generates a Markdown executive governance report for release PRs, Confluence, or Slack.
 */
export function formatExecutiveGovernanceReport(
  overview: HubOverviewResponse
): string {
  const scope = overview.projectKeyFilter
    ? `Project ${overview.projectKeyFilter}`
    : `All Projects (${overview.projects.join(', ') || 'None'})`;
  const generatedDate = new Date().toISOString().slice(0, 10);

  const lines: string[] = [
    '# SpecGuard Executive Governance Report',
    `> **Scope:** ${scope} | **Generated:** ${generatedDate} | **Compliance Score:** ${overview.complianceScore}%`,
    '',
    '## Key Governance Metrics',
    '| Metric | Count |',
    '| --- | ---: |',
    `| Governed Confluence Specs | ${overview.totals.specs} |`,
    `| Tracked Jira Tickets | ${overview.totals.tickets} |`,
    `| Active High Conflicts | ${overview.totals.conflicts} |`,
    `| Specs with Drift | ${overview.totals.driftSpecs} |`,
    `| Active Rules Enforced | ${overview.ruleStats.activeRulesEnforced} |`,
    `| Ticket-Specific Custom Rules | ${overview.ruleStats.customRulesCount} |`,
    `| Audited Rule Waivers | ${overview.totals.waivers} |`,
    `| Agent-Verified Tickets | ${overview.totals.verifiedTickets} |`,
  ];

  lines.push('', '## Unresolved Conflicts');
  if (overview.conflictQueue.length === 0) {
    lines.push('- *(No unresolved HIGH-severity specification conflicts.)*');
  } else {
    for (const c of overview.conflictQueue) {
      const ticketLabel = c.issueSummary
        ? `${c.issueKey} (${c.issueSummary})`
        : c.issueKey;
      lines.push(
        `- **[${c.severity} · ${c.detectedBy}]** ${ticketLabel} — ${c.summary} *(Specs: ${c.specTitles.join(', ') || 'N/A'})*`
      );
    }
  }

  lines.push('', '## Auditable Rule Waivers');
  if (overview.waivers.length === 0) {
    lines.push('- *(No rule waivers granted.)*');
  } else {
    for (const w of overview.waivers) {
      lines.push(
        `- **${w.issueKey}** · \`${w.docTitle}\` (${w.ruleType}): ${w.ruleText} — *By ${w.waivedBy} on ${w.waivedAt.slice(0, 10)}; Reason:* ${w.reason}`
      );
    }
  }

  lines.push('', '## Agent Verification Reports');
  if (overview.complianceReports.length === 0) {
    lines.push('- *(No coding-agent compliance reports submitted yet.)*');
  } else {
    for (const r of overview.complianceReports) {
      lines.push(
        `- **${r.issueKey}** [${r.overallStatus}] via **${r.agentName}** (${r.passCount} pass, ${r.failCount} fail, ${r.waivedCount} waived) — ${r.summary}`
      );
    }
  }

  return lines.join('\n');
}
