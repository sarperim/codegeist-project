import type {
  HubOverviewResponse,
  HubSpecSummary,
  HubTicketSummary,
} from '../../../../src/shared/types';

export type Level = 'block' | 'warn' | 'ok';

export type QueueKind =
  | 'CONFLICT'
  | 'SHIPPED_DRIFT'
  | 'EXPIRED_WAIVER'
  | 'DRIFT'
  | 'UNCOVERED_RISK';

export type QueueAction =
  | { type: 'ASK_ROVO'; label: string; prompt: string }
  | { type: 'CREATE_REMEDIATION'; label: string; issueKey: string; pageId: string }
  | { type: 'RESCAN_TICKET'; label: string; issueKey: string };

export interface QueueLine {
  mark: string;
  text: string;
  tone: 'add' | 'del' | 'red' | 'amber' | 'neutral';
}

export interface QueueItem {
  id: string;
  kind: QueueKind;
  level: Exclude<Level, 'ok'>;
  issueKey: string;
  title: string;
  tag: string;
  context: string;
  status?: string;
  why: string;
  linesTitle: string;
  lines: QueueLine[];
  source?: string;
  files: string[];
  followUpIssueKey?: string;
  action: QueueAction;
}

export const KIND_TAG: Record<QueueKind, string> = {
  CONFLICT: 'conflict',
  SHIPPED_DRIFT: 'shipped drift',
  EXPIRED_WAIVER: 'waiver expired',
  DRIFT: 'drift',
  UNCOVERED_RISK: 'no spec',
};

export function ticketLevel(t: HubTicketSummary): Level {
  if (t.activeConflictCount > 0 || t.hasShippedDrift) return 'block';
  if (t.expiredWaiverCount > 0 || t.driftCount > 0 || t.complianceOutdated) return 'warn';
  return 'ok';
}

export function ticketTag(t: HubTicketSummary): string {
  if (t.activeConflictCount > 0) return KIND_TAG.CONFLICT;
  if (t.hasShippedDrift) return KIND_TAG.SHIPPED_DRIFT;
  if (t.expiredWaiverCount > 0) return KIND_TAG.EXPIRED_WAIVER;
  if (t.driftCount > 0) return KIND_TAG.DRIFT;
  if (t.complianceOutdated) return 'report outdated';
  return 'compliant';
}

export function specLevel(s: HubSpecSummary, expiredWaiverPageIds: Set<string>): Level {
  if (s.conflictTicketKeys.length > 0 || s.shippedDriftTicketKeys.length > 0) return 'block';
  if (s.hasDrift || expiredWaiverPageIds.has(s.pageId)) return 'warn';
  return 'ok';
}

export function specTag(s: HubSpecSummary, expiredWaiverPageIds: Set<string>): string {
  if (s.conflictTicketKeys.length > 0) return 'in conflict';
  if (s.shippedDriftTicketKeys.length > 0) return 'shipped drift';
  if (s.hasDrift) return 'changed';
  if (expiredWaiverPageIds.has(s.pageId)) return 'waiver expired';
  if (s.lifecycleStatus === 'SUPERSEDED') return 'superseded';
  if (s.lifecycleStatus === 'DEPRECATED') return 'deprecated';
  if (s.lifecycleStatus === 'DRAFT') return 'draft';
  return '';
}

export function expiredWaiverPageIds(data: HubOverviewResponse): Set<string> {
  return new Set(data.expiredWaiverQueue.map((w) => w.pageId));
}

function shortTitle(title: string): string {
  const head = title.split(':')[0]?.trim();
  return head && head.length <= 14 ? head : title;
}

/** "A, B +3" so long spec lists stay on one line. */
export function listSummary(names: string[], max = 2): string {
  const unique = [...new Set(names)];
  if (unique.length <= max) return unique.join(', ');
  return `${unique.slice(0, max).join(', ')} +${unique.length - max}`;
}

export function buildQueue(data: HubOverviewResponse): QueueItem[] {
  const items: QueueItem[] = [];
  const ticketByKey = new Map(data.tickets.map((t) => [t.issueKey, t]));

  for (const c of data.conflictQueue) {
    items.push({
      id: `conflict:${c.issueKey}:${c.id}`,
      kind: 'CONFLICT',
      level: 'block',
      issueKey: c.issueKey,
      title: c.issueSummary ?? c.summary,
      tag: KIND_TAG.CONFLICT,
      context: c.specTitles.length <= 2 ? c.specTitles.map(shortTitle).join(' × ') : listSummary(c.specTitles.map(shortTitle)),
      status: ticketByKey.get(c.issueKey)?.issueStatusName,
      why: c.summary,
      linesTitle: 'Specs that disagree',
      lines: c.specTitles.map((t) => ({ mark: c.severity, text: t, tone: 'red' as const })),
      source: `${c.detectedBy === 'ROVO' ? 'Found by Rovo' : 'Found by the heuristic check'}${
        c.recommendation ? ` · ${c.recommendation}` : ''
      }`,
      files: [],
      action: {
        type: 'ASK_ROVO',
        label: 'Resolve with Rovo',
        prompt: `Audit ${c.issueKey} and resolve conflict: ${c.summary}`,
      },
    });
  }

  for (const d of data.shippedDriftQueue) {
    items.push({
      id: `shipped:${d.issueKey}:${d.pageId}`,
      kind: 'SHIPPED_DRIFT',
      level: 'block',
      issueKey: d.issueKey,
      title: d.issueSummary ?? d.specTitle,
      tag: KIND_TAG.SHIPPED_DRIFT,
      context: `${shortTitle(d.specTitle)} v${d.fromVersion} → v${d.toVersion}`,
      status: d.issueStatusName,
      why: `This was implemented against ${d.specTitle} v${d.fromVersion}. The spec changed after it shipped, so the code may no longer match it.`,
      linesTitle: `What changed in v${d.toVersion}`,
      lines: [
        ...d.addedRules.map((r) => ({ mark: '+', text: r, tone: 'add' as const })),
        ...d.removedRules.map((r) => ({ mark: '−', text: r, tone: 'del' as const })),
      ],
      source: `Agent report status: ${d.complianceStatus}`,
      files: d.affectedFiles,
      action: {
        type: 'CREATE_REMEDIATION',
        label: 'Create remediation ticket',
        issueKey: d.issueKey,
        pageId: d.pageId,
      },
    });
  }

  for (const w of data.expiredWaiverQueue) {
    items.push({
      id: `waiver:${w.issueKey}:${w.pageId}:${w.ruleText}`,
      kind: 'EXPIRED_WAIVER',
      level: 'warn',
      issueKey: w.issueKey,
      title: w.issueSummary ?? w.docTitle,
      tag: KIND_TAG.EXPIRED_WAIVER,
      context: shortTitle(w.docTitle),
      status: ticketByKey.get(w.issueKey)?.issueStatusName,
      why: `The waiver on this rule expired on ${w.expiresAt.slice(0, 10)}. The rule is enforced again, and the workflow gate blocks the next transition until it is met or waived again.`,
      linesTitle: 'Rule that was waived',
      lines: [
        { mark: w.ruleType === 'MUST_NOT' ? 'MUST NOT' : 'MUST', text: w.ruleText, tone: 'amber' },
      ],
      source: `Waived by ${w.waivedBy} · “${w.reason}”`,
      files: [],
      followUpIssueKey: w.followUpIssueKey,
      action: { type: 'RESCAN_TICKET', label: 'Re-scan ticket', issueKey: w.issueKey },
    });
  }

  const specById = new Map(data.specs.map((s) => [s.pageId, s]));
  for (const t of data.tickets) {
    if (t.driftCount === 0 || t.hasShippedDrift) continue;
    const drifted = t.driftPageIds
      .map((id) => specById.get(id))
      .filter((s): s is HubSpecSummary => Boolean(s));
    const diff = drifted
      .map((s) => s.latestDriftDiff)
      .find(
        (d) =>
          d && d.addedMust.length + d.addedMustNot.length + d.removedMust.length + d.removedMustNot.length > 0
      );
    items.push({
      id: `drift:${t.issueKey}`,
      kind: 'DRIFT',
      level: 'warn',
      issueKey: t.issueKey,
      title: t.issueSummary ?? t.issueKey,
      tag: KIND_TAG.DRIFT,
      context: listSummary(drifted.map((s) => shortTitle(s.title))) || `${t.driftCount} spec(s)`,
      status: t.issueStatusName,
      why: 'A linked spec changed after this ticket was scanned. Its Agent Context still carries the old rules until it is re-scanned.',
      linesTitle: diff ? `What changed (v${diff.fromVersion} → v${diff.toVersion})` : 'Changed specs',
      lines: diff
        ? [
            ...diff.addedMust.map((r) => ({ mark: '+ MUST', text: r, tone: 'add' as const })),
            ...diff.addedMustNot.map((r) => ({ mark: '+ MUST NOT', text: r, tone: 'add' as const })),
            ...diff.removedMust.map((r) => ({ mark: '− MUST', text: r, tone: 'del' as const })),
            ...diff.removedMustNot.map((r) => ({ mark: '− MUST NOT', text: r, tone: 'del' as const })),
          ]
        : drifted.map((s) => ({
            mark:
              s.pageVersion && s.latestPageVersion && s.pageVersion !== s.latestPageVersion
                ? `v${s.pageVersion}→${s.latestPageVersion}`
                : 'changed',
            text: s.title,
            tone: 'amber' as const,
          })),
      files: [],
      action: { type: 'RESCAN_TICKET', label: 'Re-scan ticket', issueKey: t.issueKey },
    });
  }

  for (const u of data.uncoveredHighRiskTickets) {
    items.push({
      id: `risk:${u.issueKey}`,
      kind: 'UNCOVERED_RISK',
      level: 'warn',
      issueKey: u.issueKey,
      title: u.summary,
      tag: KIND_TAG.UNCOVERED_RISK,
      context: 'nothing linked',
      status: u.statusName,
      why: 'This ticket touches high-risk areas but no spec is linked, so coding agents get no guardrails for it.',
      linesTitle: 'Risk words found',
      lines: [{ mark: 'risk', text: u.matchedRiskKeywords.join(', '), tone: 'neutral' }],
      source: 'Keyword scan of summary and description',
      files: [],
      action: { type: 'RESCAN_TICKET', label: 'Scan and govern', issueKey: u.issueKey },
    });
  }

  const rank: Record<QueueKind, number> = {
    CONFLICT: 0,
    SHIPPED_DRIFT: 1,
    EXPIRED_WAIVER: 2,
    DRIFT: 3,
    UNCOVERED_RISK: 4,
  };
  return items.sort((a, b) => rank[a.kind] - rank[b.kind]);
}

export interface HealthSummary {
  blocking: number;
  review: number;
  healthyTickets: number;
}

export function summarize(queue: QueueItem[], data: HubOverviewResponse): HealthSummary {
  const blocking = queue.filter((q) => q.level === 'block').length;
  const review = queue.length - blocking;
  const healthyTickets = data.tickets.filter((t) => ticketLevel(t) === 'ok').length;
  return { blocking, review, healthyTickets };
}
