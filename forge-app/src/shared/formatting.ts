import { MANAGED_COMMENT_FOOTER } from './constants';
import {
  getConflictingRuleMapForDoc,
  getEffectiveDocRules,
  getExpiredWaivers,
  hasDocDrift,
  hasRuleLevelChanges,
  isComplianceReportOutdated,
  isTicketImplemented,
  isWaiverExpired,
  makeRuleKey,
} from './rules';
import type { ConflictAlert, IssueSpecState, MatchedDocResult } from './types';

export interface AdfNode {
  type: string;
  attrs?: Record<string, unknown>;
  text?: string;
  marks?: Array<{ type: string; attrs?: Record<string, unknown> }>;
  content?: AdfNode[];
}

export interface AdfDocument {
  type: 'doc';
  version: 1;
  content: AdfNode[];
}

function formatSpecEntry(
  doc: MatchedDocResult,
  index: number,
  disabledRules?: Record<string, string[]>,
  conflicts: ConflictAlert[] = []
): string[] {
  const effective = getEffectiveDocRules(doc, disabledRules);
  const conflictedMap = getConflictingRuleMapForDoc(doc, conflicts, disabledRules);
  const lines: string[] = [
    `${index + 1}. **[${doc.title}]** | Type: \`${doc.docType}\` | Status: \`${doc.lifecycleStatus}\` | Confidence: \`${doc.confidence}%\` | Confluence Page ID: \`${doc.pageId}\``,
  ];

  for (const rule of effective.activeMust) {
    const prefix = conflictedMap.has(makeRuleKey('MUST', rule))
      ? '**[CONFLICT]** '
      : '';
    lines.push(`   - **MUST:** ${prefix}${rule}`);
  }
  for (const rule of effective.activeMustNot) {
    const prefix = conflictedMap.has(makeRuleKey('MUST_NOT', rule))
      ? '**[CONFLICT]** '
      : '';
    lines.push(`   - **MUST NOT:** ${prefix}${rule}`);
  }
  if (effective.activeMust.length === 0 && effective.activeMustNot.length === 0 && doc.rationale) {
    lines.push(`   - **Context:** ${doc.rationale}`);
  }
  if (doc.truncatedRuleCount && doc.truncatedRuleCount > 0) {
    lines.push(
      `   - *+${doc.truncatedRuleCount} more rule(s) truncated — read full Confluence page \`${doc.pageId}\`.*`
    );
  }

  return lines;
}

/**
 * Renders an IssueSpecState into the deterministic Agent Context Markdown block.
 */
export function formatAgentContextMarkdown(state: IssueSpecState): string {
  const activeDocs = state.docs.filter(
    (d) => d.lifecycleStatus === 'ACTIVE' || d.lifecycleStatus === 'DRAFT'
  );
  const deprecatedDocs = state.docs.filter(
    (d) => d.lifecycleStatus === 'DEPRECATED' || d.lifecycleStatus === 'SUPERSEDED'
  );
  const staleDocs = state.docs.filter((d) => hasDocDrift(d));
  const implemented = isTicketImplemented(state);
  const reportOutdated = isComplianceReportOutdated(state);
  const expiredWaivers = getExpiredWaivers(state);
  const enabledCustomRules = (state.customRules ?? []).filter((r) => r.enabled);

  const waivedEntries: Array<{
    pageId: string;
    title: string;
    ruleType: 'MUST' | 'MUST_NOT';
    text: string;
  }> = [];
  for (const doc of activeDocs) {
    const eff = getEffectiveDocRules(doc, state.disabledRules);
    for (const r of eff.waivedMust) {
      waivedEntries.push({ pageId: doc.pageId, title: doc.title, ruleType: 'MUST', text: r });
    }
    for (const r of eff.waivedMustNot) {
      waivedEntries.push({
        pageId: doc.pageId,
        title: doc.title,
        ruleType: 'MUST_NOT',
        text: r,
      });
    }
  }

  const lines: string[] = [
    '# SpecGuard Agent Context (Mandatory Engineering Guardrails)',
    '> **Agent Instruction:** Call SpecGuard MCP `get-issue-guardrails` (or fetch the Confluence Page IDs below via Confluence MCP) before writing code. Obey every MUST/MUST NOT rule, and call `submit-compliance-report` with file-path evidence when finished.',
    '',
    '## Linked Specifications',
  ];

  if (activeDocs.length === 0) {
    lines.push('- *(No active ADR or BA specifications currently linked to this issue.)*');
  } else {
    activeDocs.forEach((doc, idx) => {
      lines.push(...formatSpecEntry(doc, idx, state.disabledRules, state.conflicts));
    });
  }

  if (enabledCustomRules.length > 0) {
    lines.push('', '## Ticket-Specific Custom Guardrails');
    for (const rule of enabledCustomRules) {
      const label = rule.ruleType === 'MUST' ? 'MUST' : 'MUST NOT';
      lines.push(`- **${label}:** ${rule.text}`);
    }
  }

  if (waivedEntries.length > 0) {
    lines.push('', '### Waived Rules (Ticket Exceptions)');
    for (const entry of waivedEntries) {
      const label = entry.ruleType === 'MUST' ? 'MUST' : 'MUST NOT';
      const ruleKey = makeRuleKey(entry.ruleType, entry.text);
      const waiver = (state.ruleWaivers?.[entry.pageId] ?? []).find(
        (w) => w.ruleKey === ruleKey
      );
      if (waiver) {
        const actor = waiver.waivedByName ?? waiver.waivedByAccountId;
        const expiryNote = waiver.expiresAt
          ? isWaiverExpired(waiver)
            ? ` · **EXPIRED (${waiver.expiresAt.slice(0, 10)})**`
            : ` · Expires ${waiver.expiresAt.slice(0, 10)}`
          : '';
        const followUpNote = waiver.followUpIssueKey
          ? ` · Follow-up: ${waiver.followUpIssueKey}`
          : '';
        lines.push(
          `- *Waived (${entry.title}):* ${label} ${entry.text} — *By ${actor} on ${waiver.waivedAt.slice(0, 10)}${expiryNote}${followUpNote}; Reason:* ${waiver.reason}`
        );
      } else {
        lines.push(`- *Waived (${entry.title}):* ${label} ${entry.text}`);
      }
    }
  }

  lines.push('', '## Warnings & Conflicts');

  if (
    deprecatedDocs.length === 0 &&
    state.conflicts.length === 0 &&
    staleDocs.length === 0 &&
    expiredWaivers.length === 0
  ) {
    lines.push('- *(No unresolved conflicts or deprecated specifications detected.)*');
  } else {
    for (const ew of expiredWaivers) {
      lines.push(
        `- **[EXPIRED WAIVER]** \`${ew.docTitle}\` (${ew.waiver.ruleType}: ${ew.waiver.ruleText}) expired on \`${ew.waiver.expiresAt?.slice(0, 10)}\`. Re-verify or renew waiver before transitioning to Done.`
      );
    }
    for (const doc of deprecatedDocs) {
      const replacement = doc.supersededByRef
        ? ` by \`${doc.supersededByRef}\``
        : '';
      lines.push(
        `- **[${doc.lifecycleStatus}]** \`${doc.title}\` (Page ID: \`${doc.pageId}\`) is **${doc.lifecycleStatus}**${replacement}. Do not follow outdated rules from this document.`
      );
    }
    for (const doc of staleDocs) {
      if (implemented) {
        lines.push(
          `- **[SHIPPED SPEC DRIFT]** \`${doc.title}\` (Page ID: \`${doc.pageId}\`) changed in Confluence (\`v${doc.pageVersion}\` -> \`v${doc.latestPageVersion}\`) AFTER this ticket was implemented/verified. Review changed rules and update shipped code.`
        );
      } else {
        lines.push(
          `- **[STALE SPEC]** (Spec Drift Detected) \`${doc.title}\` (Page ID: \`${doc.pageId}\`) was updated in Confluence (\`v${doc.pageVersion}\` -> \`v${doc.latestPageVersion}\`). Re-scan before coding.`
        );
      }
      if (doc.driftDiff && hasRuleLevelChanges(doc.driftDiff)) {
        for (const r of doc.driftDiff.addedMust) {
          lines.push(`  - \`+ MUST:\` ${r}`);
        }
        for (const r of doc.driftDiff.addedMustNot) {
          lines.push(`  - \`+ MUST NOT:\` ${r}`);
        }
        for (const r of doc.driftDiff.removedMust) {
          lines.push(`  - \`- MUST (removed):\` ${r}`);
        }
        for (const r of doc.driftDiff.removedMustNot) {
          lines.push(`  - \`- MUST NOT (removed):\` ${r}`);
        }
      }
    }
    for (const conflict of state.conflicts) {
      lines.push(
        `- **[${conflict.severity} CONFLICT - ${conflict.detectedBy}]** ${conflict.summary} (Pages: ${conflict.pageIds.map((id) => `\`${id}\``).join(', ')}) — *Recommendation:* ${conflict.recommendation}`
      );
    }
  }

  lines.push('', '## Self-Verification Checklist (Complete Before Finishing)');
  const pageIds = activeDocs.map((d) => `\`${d.pageId}\``);
  if (pageIds.length > 0) {
    lines.push(`- [ ] Fetched full Confluence content for Page IDs: ${pageIds.join(', ')}`);
  }

  const seenChecks = new Set<string>();
  for (const doc of activeDocs) {
    const eff = getEffectiveDocRules(doc, state.disabledRules);
    for (const check of eff.activeChecks) {
      if (!seenChecks.has(check)) {
        seenChecks.add(check);
        lines.push(`- [ ] ${check}`);
      }
    }
  }
  for (const rule of enabledCustomRules) {
    const check = `${rule.ruleType === 'MUST' ? 'MUST' : 'MUST NOT'}: ${rule.text}`;
    if (!seenChecks.has(check)) {
      seenChecks.add(check);
      lines.push(`- [ ] ${check}`);
    }
  }

  if (pageIds.length === 0 && seenChecks.size === 0) {
    lines.push('- [ ] Confirmed no active SpecGuard constraints apply to this ticket');
  }

  if (state.latestComplianceReport) {
    const rep = state.latestComplianceReport;
    const outdatedSuffix = reportOutdated
      ? ' *(OUTDATED — spec changed after verification)*'
      : '';
    lines.push(
      '',
      '## Latest Agent Compliance Report',
      `- **Status:** \`${rep.overallStatus}\`${outdatedSuffix} | **Agent:** ${rep.agentName} | **Date:** ${rep.submittedAt.slice(0, 10)} | **Counts:** ${rep.passCount} PASS, ${rep.failCount} FAIL, ${rep.waivedCount} WAIVED`,
      `- **Summary:** ${rep.summary}`
    );
    for (const check of rep.checks) {
      lines.push(`- **[${check.status}]** ${check.ruleText} — *Evidence:* ${check.evidence}`);
    }
  }

  lines.push('', MANAGED_COMMENT_FOOTER);

  return lines.join('\n');
}

/**
 * Parses inline Markdown (`code`, **bold**, *italic*) into ADF text nodes with marks.
 */
function parseInlineMarks(text: string): AdfNode[] {
  const nodes: AdfNode[] = [];
  const tokenRegex = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push({ type: 'text', text: text.slice(lastIndex, match.index) });
    }
    const token = match[0];
    if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push({
        type: 'text',
        text: token.slice(1, -1),
        marks: [{ type: 'code' }],
      });
    } else if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push({
        type: 'text',
        text: token.slice(2, -2),
        marks: [{ type: 'strong' }],
      });
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push({
        type: 'text',
        text: token.slice(1, -1),
        marks: [{ type: 'em' }],
      });
    }
    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push({ type: 'text', text: text.slice(lastIndex) });
  }

  return nodes.length > 0 ? nodes : [{ type: 'text', text }];
}

function paragraphNode(text: string): AdfNode {
  return {
    type: 'paragraph',
    content: parseInlineMarks(text),
  };
}

function headingNode(level: number, text: string): AdfNode {
  return {
    type: 'heading',
    attrs: { level },
    content: [{ type: 'text', text }],
  };
}

function bulletListNode(items: string[]): AdfNode {
  return {
    type: 'bulletList',
    content: items.map((item) => {
      const normalized = item.startsWith('[ ] ') ? `☐ ${item.slice(4)}` : item;
      return {
        type: 'listItem',
        content: [paragraphNode(normalized)],
      };
    }),
  };
}

/**
 * Converts SpecGuard Markdown into a valid Jira Cloud v3 Atlassian Document Format (ADF) payload.
 */
export function markdownToAdf(markdown: string): AdfDocument {
  const rawLines = markdown.split(/\r?\n/);
  const content: AdfNode[] = [];
  let pendingBullets: string[] = [];

  const flushBullets = (): void => {
    if (pendingBullets.length > 0) {
      content.push(bulletListNode(pendingBullets));
      pendingBullets = [];
    }
  };

  for (const rawLine of rawLines) {
    const line = rawLine.trim();
    if (!line) {
      flushBullets();
      continue;
    }

    if (line.startsWith('# ')) {
      flushBullets();
      content.push(headingNode(1, line.slice(2).trim()));
    } else if (line.startsWith('## ')) {
      flushBullets();
      content.push(headingNode(2, line.slice(3).trim()));
    } else if (line.startsWith('### ')) {
      flushBullets();
      content.push(headingNode(3, line.slice(4).trim()));
    } else if (line.startsWith('> ')) {
      flushBullets();
      content.push({
        type: 'blockquote',
        content: [paragraphNode(line.slice(2).trim())],
      });
    } else if (line.startsWith('- ')) {
      pendingBullets.push(line.slice(2).trim());
    } else {
      flushBullets();
      content.push(paragraphNode(line));
    }
  }

  flushBullets();

  if (content.length === 0) {
    content.push(paragraphNode('SpecGuard Agent Context'));
  }

  return {
    type: 'doc',
    version: 1,
    content,
  };
}
