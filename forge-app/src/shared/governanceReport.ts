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
    `| Shipped Feature Drift (Done/Verified) | ${overview.totals.shippedDriftTickets} |`,
    `| Active Rules Enforced | ${overview.ruleStats.activeRulesEnforced} |`,
    `| Ticket-Specific Custom Rules | ${overview.ruleStats.customRulesCount} |`,
    `| Audited Rule Waivers | ${overview.totals.waivers} |`,
    `| Expired Rule Waivers | ${overview.totals.expiredWaivers} |`,
    `| Uncovered High-Risk Tickets | ${overview.totals.uncoveredHighRiskTickets} |`,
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

  lines.push('', '## Shipped Feature Drift (Post-Implementation Spec Changes)');
  if (overview.shippedDriftQueue.length === 0) {
    lines.push('- *(No shipped or verified tickets impacted by post-implementation spec changes.)*');
  } else {
    for (const d of overview.shippedDriftQueue) {
      const ticketLabel = d.issueSummary
        ? `${d.issueKey} (${d.issueSummary})`
        : d.issueKey;
      const statusLabel = d.issueStatusName ?? d.complianceStatus;
      lines.push(
        `- **${ticketLabel}** [${statusLabel}] · \`${d.specTitle}\` (\`v${d.fromVersion}\` -> \`v${d.toVersion}\`)`
      );
      if (d.addedRules.length > 0) {
        lines.push(`  - Added: ${d.addedRules.join(' | ')}`);
      }
      if (d.removedRules.length > 0) {
        lines.push(`  - Removed: ${d.removedRules.join(' | ')}`);
      }
      if (d.affectedFiles.length > 0) {
        lines.push(`  - Previously Verified Code: ${d.affectedFiles.join(', ')}`);
      }
    }
  }

  lines.push('', '## Expired Rule Waivers');
  if (overview.expiredWaiverQueue.length === 0) {
    lines.push('- *(No expired rule waivers.)*');
  } else {
    for (const ew of overview.expiredWaiverQueue) {
      lines.push(
        `- **${ew.issueKey}** · \`${ew.docTitle}\` (${ew.ruleType}): ${ew.ruleText} — *Expired ${ew.expiresAt}*${ew.followUpIssueKey ? ` (Follow-up: ${ew.followUpIssueKey})` : ''}`
      );
    }
  }

  lines.push('', '## Most-Waived Rule Hotspots');
  if (overview.waiverHotspots.length === 0) {
    lines.push('- *(No rules waived 2+ times across the project.)*');
  } else {
    for (const h of overview.waiverHotspots) {
      lines.push(
        `- **${h.docTitle}** (${h.ruleType}) — waived **${h.waiverCount}x** across ${h.ticketKeys.join(', ')}: ${h.ruleText}`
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
