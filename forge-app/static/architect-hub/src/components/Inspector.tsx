import React from 'react';
import type { HubOverviewResponse, HubSpecSummary, HubTicketSummary } from '../../../../src/shared/types';
import type { Focus, RuleNode } from '../lib/graph';
import {
  expiredWaiverPageIds,
  type HealthSummary,
  type QueueItem,
  specLevel,
  specTag,
  ticketLevel,
  ticketTag,
} from '../lib/health';
import type { HubActions } from '../hooks/useHub';
import { BusyButton, Mark, Tag, formatDocType, relativeTime, specCode } from './ui';

interface InspectorProps {
  data: HubOverviewResponse;
  queue: QueueItem[];
  summary: HealthSummary;
  focus: Focus | null;
  rule: RuleNode | null;
  onFocus: (focus: Focus | null) => void;
  onRule: (ruleId: string | null) => void;
  actions: HubActions;
  busyKey: string | null;
  rovoAvailable: boolean;
  onOpenQueue: () => void;
}

const OVERVIEW_LIMIT = 6;

export function Inspector(props: InspectorProps) {
  const { data, focus, rule } = props;
  const spec = focus?.kind === 'spec' ? data.specs.find((s) => s.pageId === focus.id) : undefined;
  const ticket = focus?.kind === 'ticket' ? data.tickets.find((t) => t.issueKey === focus.id) : undefined;

  return (
    <aside className="sg-inspector" aria-label="Inspector" key={rule?.id ?? focus?.id ?? 'overview'}>
      {rule ? (
        <RuleDetail {...props} rule={rule} />
      ) : spec ? (
        <SpecDetail {...props} spec={spec} />
      ) : ticket ? (
        <TicketDetail {...props} ticket={ticket} />
      ) : (
        <Overview {...props} />
      )}
    </aside>
  );
}

function BackLink({ onClick, label = 'Project health' }: { onClick: () => void; label?: string }) {
  return (
    <button type="button" className="sg-link" style={{ fontSize: 12, alignSelf: 'flex-start' }} onClick={onClick}>
      ← {label}
    </button>
  );
}

function Overview({ data, queue, summary, onFocus, actions, busyKey, onOpenQueue }: InspectorProps) {
  const total = Math.max(1, data.tickets.length);
  const blockedTickets = data.tickets.filter((t) => ticketLevel(t) === 'block').length;
  const reviewTickets = data.tickets.filter((t) => ticketLevel(t) === 'warn').length;
  const outdated = data.specs.filter((s) => s.lifecycleStatus === 'DEPRECATED' || s.lifecycleStatus === 'SUPERSEDED');
  const lastSync = data.tickets.map((t) => t.lastSyncedAt).filter(Boolean).sort().pop();
  const ticketKeys = new Set(data.tickets.map((t) => t.issueKey));

  const pick = (item: QueueItem) => {
    if (ticketKeys.has(item.issueKey)) onFocus({ kind: 'ticket', id: item.issueKey });
    else actions.openTicket(item.issueKey);
  };

  const groups: Array<{ level: 'block' | 'warn'; title: string; hint: string; items: QueueItem[] }> = [
    {
      level: 'block',
      title: `Blocking · ${summary.blocking}`,
      hint: 'These fail the compliance gate on their next transition.',
      items: queue.filter((q) => q.level === 'block'),
    },
    {
      level: 'warn',
      title: `To review · ${summary.review}`,
      hint: 'Not blocking yet. Re-scan or update the ticket.',
      items: queue.filter((q) => q.level === 'warn'),
    },
  ];

  return (
    <>
      <div className="sg-ins-head">
        <div className="sg-ins-eyebrow">{data.projectKeyFilter || 'All projects'} · project health</div>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
          <h1 className="sg-score sg-num">{data.complianceScore}%</h1>
          <span className="sg-subtle" style={{ fontSize: 12 }}>compliance score</span>
        </div>
        <div className="sg-bar" aria-hidden="true">
          <span className="ok" style={{ width: `${((total - blockedTickets - reviewTickets) / total) * 100}%` }} />
          <span className="block" style={{ width: `${(blockedTickets / total) * 100}%` }} />
          <span className="warn" style={{ width: `${(reviewTickets / total) * 100}%` }} />
        </div>
        <div className="sg-muted sg-num" style={{ fontSize: 12 }}>
          {lastSync ? `Last scan ${relativeTime(lastSync)} · ` : ''}
          {data.totals.specs} specs · {data.totals.tickets} tickets
        </div>
      </div>

      {queue.length === 0 ? (
        <div className="sg-ins-body">
          <div className="sg-why" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <Mark level="ok" />
            <span>Nothing to fix. Every tracked ticket meets its rules.</span>
          </div>
        </div>
      ) : (
        groups
          .filter((g) => g.items.length > 0)
          .map((g, gi) => (
            <div key={g.level} style={{ paddingTop: 12, borderTop: gi > 0 ? '1px solid var(--sg-hairline)' : undefined, marginTop: gi > 0 ? 6 : 0 }}>
              <div style={{ padding: '0 18px 4px' }}>
                <h2 className={`sg-section-title ${g.level}`} style={{ margin: 0 }}>{g.title}</h2>
                <div className="sg-muted" style={{ fontSize: 11 }}>{g.hint}</div>
              </div>
              {g.items.slice(0, OVERVIEW_LIMIT).map((item) => (
                <button key={item.id} type="button" className="sg-issue" onClick={() => pick(item)}>
                  <span className="sg-issue-meta">
                    <span className="sg-mono sg-subtle">{item.issueKey}</span>
                    <Tag level={item.level}>{item.tag}</Tag>
                    <span className="sg-muted">{item.context}</span>
                  </span>
                  <span style={{ fontSize: 12.5 }}>{item.title}</span>
                </button>
              ))}
              {g.items.length > OVERVIEW_LIMIT && (
                <button type="button" className="sg-link" style={{ fontSize: 12, padding: '4px 18px 8px' }} onClick={onOpenQueue}>
                  See all {g.items.length} in the queue
                </button>
              )}
            </div>
          ))
      )}

      {(outdated.length > 0 || data.unlinkedSpecs.length > 0) && (
        <div className="sg-ins-body" style={{ borderTop: '1px solid var(--sg-hairline)', marginTop: 6 }}>
          <div>
            <h2 className="sg-section-title">Housekeeping</h2>
            {outdated.length > 0 && (
              <div className="sg-list-row">
                <span>{outdated.length} specs</span>
                <span>
                  Superseded or deprecated specs are still linked to open tickets.{' '}
                  <BusyButton busy={busyKey === 'dismiss'} className="sg-link" onClick={() => void actions.dismissOutdated()}>
                    Remove them from tickets
                  </BusyButton>
                </span>
              </div>
            )}
            {data.unlinkedSpecs.slice(0, 5).map((u) => (
              <div key={u.pageId} className="sg-list-row">
                <span>orphan</span>
                <span>
                  <button type="button" className="sg-link" onClick={() => actions.openUrl(u.url)}>
                    {u.title}
                  </button>{' '}
                  <span className="sg-muted">has no tickets · {u.spaceKey}</span>
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="sg-ins-actions">
        <BusyButton busy={busyKey === 'all'} className="sg-btn primary" onClick={() => void actions.resyncAll()}>
          {busyKey === 'all' ? 'Scanning…' : 'Re-scan all tickets'}
        </BusyButton>
        <button type="button" className="sg-btn" onClick={() => void actions.reload()}>
          Refresh data
        </button>
      </div>
    </>
  );
}

function SpecDetail({ data, spec, onFocus, actions, busyKey }: InspectorProps & { spec: HubSpecSummary }) {
  const expired = expiredWaiverPageIds(data);
  const level = specLevel(spec, expired);
  const tag = specTag(spec, expired) || 'healthy';
  const diff = spec.latestDriftDiff;
  const diffRows = diff
    ? [
        ...diff.addedMust.map((r) => ({ k: '+ MUST', r, tone: 'add' })),
        ...diff.addedMustNot.map((r) => ({ k: '+ MUST NOT', r, tone: 'add' })),
        ...diff.removedMust.map((r) => ({ k: '− MUST', r, tone: 'del' })),
        ...diff.removedMustNot.map((r) => ({ k: '− MUST NOT', r, tone: 'del' })),
      ]
    : [];
  const why =
    spec.conflictTicketKeys.length > 0
      ? `Its rules clash with another spec on ${spec.conflictTicketKeys.join(', ')}. Decide which spec wins, or narrow a rule.`
      : spec.shippedDriftTicketKeys.length > 0
        ? `It changed after ${spec.shippedDriftTicketKeys.join(', ')} shipped. That code may no longer match the spec.`
        : spec.hasDrift
          ? `Version ${spec.latestPageVersion} is newer than the version linked tickets were scanned against.`
          : spec.lifecycleStatus === 'SUPERSEDED'
            ? `Superseded${spec.supersededByRef ? ` by ${spec.supersededByRef}` : ''}. Move its open tickets to the new spec.`
            : 'Nothing to fix. A change to this spec flags every ticket below the moment the page is edited.';
  const ticketByKey = new Map(data.tickets.map((t) => [t.issueKey, t]));

  return (
    <>
      <div className="sg-ins-head">
        <BackLink onClick={() => onFocus(null)} />
        <div className="sg-ins-eyebrow">
          <span>
            {specCode(spec.title) || 'Spec'} · {formatDocType(spec.docType)} · v{spec.latestPageVersion ?? spec.pageVersion ?? 1} · {spec.spaceKey}
          </span>
          <Tag level={tag === 'healthy' ? 'ok' : level}>{tag}</Tag>
        </div>
        <h1 className="sg-ins-title">{spec.title}</h1>
        <button type="button" className="sg-link" style={{ fontSize: 12, alignSelf: 'flex-start' }} onClick={() => actions.openUrl(spec.url)}>
          Open in Confluence
        </button>
      </div>
      <div className="sg-ins-body">
        <div className={`sg-why ${level === 'ok' ? '' : level}`}>{why}</div>

        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <h2 className="sg-section-title">Blast radius</h2>
            <span className="sg-num" style={{ fontSize: 15, fontWeight: 600 }}>
              {Math.min(100, spec.blastRadiusScore)}
              <span className="sg-muted" style={{ fontSize: 12, fontWeight: 400 }}> / 100</span>
            </span>
          </div>
          <div className="sg-bar" aria-hidden="true">
            <span className="brand" style={{ width: `${Math.min(100, spec.blastRadiusScore)}%` }} />
          </div>
          <div style={{ marginTop: 8 }}>
            {spec.affectedTicketKeys.map((k) => {
              const t = ticketByKey.get(k);
              const flag = spec.conflictTicketKeys.includes(k)
                ? 'conflict'
                : spec.shippedDriftTicketKeys.includes(k)
                  ? 'shipped drift'
                  : '';
              return (
                <div key={k} className={`sg-list-row${flag ? ' red' : ''}`}>
                  <button type="button" className="sg-link sg-mono" style={{ fontSize: 11, width: 64 }} onClick={() => (t ? onFocus({ kind: 'ticket', id: k }) : actions.openTicket(k))}>
                    {k}
                  </button>
                  <span>
                    {t?.issueSummary ?? 'Ticket'}
                    {flag && <span className="sg-level-block"> · {flag}</span>}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {diffRows.length > 0 && diff && (
          <div>
            <h2 className="sg-section-title">What changed · v{diff.fromVersion} → v{diff.toVersion}</h2>
            {diffRows.map((d, i) => (
              <div key={i} className={`sg-list-row ${d.tone}`}>
                <span>{d.k}</span>
                <span className="sg-mono">{d.r}</span>
              </div>
            ))}
          </div>
        )}

        <div>
          <h2 className="sg-section-title">Rules · {spec.mustRules.length + spec.mustNotRules.length}</h2>
          {spec.mustRules.map((r, i) => (
            <div key={`m${i}`} className="sg-list-row"><span>MUST</span><span className="sg-mono">{r}</span></div>
          ))}
          {spec.mustNotRules.map((r, i) => (
            <div key={`n${i}`} className="sg-list-row red"><span>MUST NOT</span><span className="sg-mono">{r}</span></div>
          ))}
        </div>
      </div>
      <div className="sg-ins-actions">
        {spec.lifecycleStatus === 'SUPERSEDED' && spec.supersededByRef && (
          <BusyButton
            busy={busyKey === `migrate:${spec.pageId}`}
            className="sg-btn primary"
            onClick={async () => {
              const next = await actions.migrateSuperseded(spec.pageId);
              if (next) onFocus({ kind: 'spec', id: next });
            }}
          >
            Move tickets to {spec.supersededByRef}
          </BusyButton>
        )}
        <BusyButton
          busy={busyKey === `spec:${spec.pageId}`}
          className={`sg-btn${spec.lifecycleStatus === 'SUPERSEDED' ? '' : ' primary'}`}
          onClick={() => void actions.resyncSpecTickets(spec.pageId)}
        >
          {busyKey === `spec:${spec.pageId}` ? 'Re-syncing…' : `Re-sync ${spec.affectedTicketKeys.length} tickets`}
        </BusyButton>
      </div>
    </>
  );
}

function TicketDetail({ data, queue, ticket, onFocus, actions, busyKey, rovoAvailable }: InspectorProps & { ticket: HubTicketSummary }) {
  const level = ticketLevel(ticket);
  const items = queue.filter((q) => q.issueKey === ticket.issueKey);
  const lead = items[0];
  const specById = new Map(data.specs.map((s) => [s.pageId, s]));
  const why =
    lead?.why ??
    (ticket.complianceOutdated
      ? 'The last agent report was checked against an older spec version. Ask the coding agent to verify again.'
      : 'Nothing to fix. Coding agents get these rules through the SpecGuard MCP server and the Agent Context field.');
  const report =
    ticket.complianceStatus === 'PENDING' ? 'No agent report yet' : `Agent report ${ticket.complianceStatus.toLowerCase()}`;

  return (
    <>
      <div className="sg-ins-head">
        <BackLink onClick={() => onFocus(null)} />
        <div className="sg-ins-eyebrow">
          <span className="sg-mono">{ticket.issueKey}</span>
          <span>{ticket.issueStatusName}</span>
          <Tag level={level}>{ticketTag(ticket)}</Tag>
        </div>
        <h1 className="sg-ins-title">{ticket.issueSummary ?? ticket.issueKey}</h1>
        <div className="sg-muted" style={{ fontSize: 12 }}>
          {report}
          {ticket.complianceOutdated ? ' · outdated' : ''} · {ticket.waivedRuleCount} waived rules
        </div>
      </div>
      <div className="sg-ins-body">
        <div className={`sg-why ${level === 'ok' ? '' : level}`}>{why}</div>
        {lead && lead.lines.length > 0 && (
          <div>
            <h2 className="sg-section-title">{lead.linesTitle}</h2>
            {lead.lines.map((l, i) => (
              <div key={i} className={`sg-list-row ${l.tone}`}>
                <span>{l.mark}</span>
                <span className="sg-mono">{l.text}</span>
              </div>
            ))}
            {lead.files.length > 0 && (
              <div className="sg-muted sg-mono" style={{ fontSize: 11.5, paddingTop: 6 }}>
                {lead.files.join(', ')}
              </div>
            )}
          </div>
        )}
        <div>
          <h2 className="sg-section-title">Linked specs · {ticket.linkedPageIds.length}</h2>
          {ticket.linkedPageIds.map((id) => {
            const s = specById.get(id);
            const flag = ticket.conflictPageIds.includes(id)
              ? 'conflict'
              : ticket.driftPageIds.includes(id)
                ? 'changed'
                : '';
            return (
              <div key={id} className={`sg-list-row${flag === 'conflict' ? ' red' : flag ? ' amber' : ''}`}>
                <span>{s ? specCode(s.title) || formatDocType(s.docType) : id}</span>
                <span>
                  {s ? (
                    <button type="button" className="sg-link" onClick={() => onFocus({ kind: 'spec', id })}>
                      {s.title}
                    </button>
                  ) : (
                    'Spec not in scope'
                  )}
                  {flag && <span className={flag === 'conflict' ? 'sg-level-block' : 'sg-level-warn'}> · {flag}</span>}
                </span>
              </div>
            );
          })}
        </div>
        {lead?.followUpIssueKey && (
          <div className="sg-muted" style={{ fontSize: 12 }}>
            Follow-up ticket{' '}
            <button type="button" className="sg-link" onClick={() => actions.openTicket(lead.followUpIssueKey!)}>
              {lead.followUpIssueKey}
            </button>
          </div>
        )}
      </div>
      <div className="sg-ins-actions">
        {lead && <QueueActionButton item={lead} actions={actions} busyKey={busyKey} rovoAvailable={rovoAvailable} primary />}
        {(!lead || lead.action.type !== 'RESCAN_TICKET') && (
          <BusyButton busy={busyKey === `ticket:${ticket.issueKey}`} className={`sg-btn${lead ? '' : ' primary'}`} onClick={() => void actions.resyncTicket(ticket.issueKey)}>
            Re-scan
          </BusyButton>
        )}
        <button type="button" className="sg-btn" onClick={() => actions.openTicket(ticket.issueKey)}>
          Open in Jira
        </button>
      </div>
    </>
  );
}

function RuleDetail({ data, rule, onRule, actions, rovoAvailable }: InspectorProps & { rule: RuleNode }) {
  const spec = data.specs.find((s) => s.pageId === rule.pageId);
  const tickets = data.tickets.filter((t) => t.linkedPageIds.includes(rule.pageId));
  const prompt = `Explain the rule "${rule.ruleType} ${rule.text}" from ${spec?.title ?? 'this spec'} and check whether ${tickets
    .map((t) => t.issueKey)
    .join(', ')} follow it.`;
  return (
    <>
      <div className="sg-ins-head">
        <BackLink onClick={() => onRule(null)} label="Back" />
        <div className="sg-ins-eyebrow">
          <span>Rule · {spec ? specCode(spec.title) || formatDocType(spec.docType) : ''}</span>
          {rule.isNew && <Tag level="warn">new in v{spec?.latestPageVersion}</Tag>}
        </div>
        <h1 className="sg-ins-title sg-mono" style={{ fontSize: 14 }}>
          {rule.ruleType} {rule.text}
        </h1>
        {spec && <div className="sg-muted" style={{ fontSize: 12 }}>From {spec.title}</div>}
      </div>
      <div className="sg-ins-body">
        <div className={`sg-why ${rule.level === 'ok' ? '' : rule.level}`}>
          {rule.isNew
            ? 'This rule was added in the latest version of the spec. Tickets scanned earlier do not carry it yet.'
            : 'Every ticket below carries this rule in its Agent Context, so coding agents see it before they write code.'}
        </div>
        <div>
          <h2 className="sg-section-title">Tickets bound by this rule · {tickets.length}</h2>
          {tickets.map((t) => (
            <div key={t.issueKey} className="sg-list-row">
              <button type="button" className="sg-link sg-mono" style={{ fontSize: 11, width: 64 }} onClick={() => actions.openTicket(t.issueKey)}>
                {t.issueKey}
              </button>
              <span>{t.issueSummary}</span>
            </div>
          ))}
        </div>
      </div>
      <div className="sg-ins-actions">
        {rovoAvailable && (
          <button type="button" className="sg-btn primary" onClick={() => void actions.askRovo(prompt)}>
            Ask Rovo about this rule
          </button>
        )}
        {spec && (
          <button type="button" className="sg-btn" onClick={() => actions.openUrl(spec.url)}>
            Open spec
          </button>
        )}
      </div>
    </>
  );
}

export function QueueActionButton({
  item,
  actions,
  busyKey,
  rovoAvailable,
  primary,
}: {
  item: QueueItem;
  actions: HubActions;
  busyKey: string | null;
  rovoAvailable: boolean;
  primary?: boolean;
}) {
  const cls = `sg-btn${primary ? ' primary' : ''}`;
  const a = item.action;
  if (a.type === 'ASK_ROVO') {
    if (!rovoAvailable) return null;
    return (
      <button type="button" className={cls} onClick={() => void actions.askRovo(a.prompt)}>
        {a.label}
      </button>
    );
  }
  if (a.type === 'CREATE_REMEDIATION') {
    const key = `remediate:${a.issueKey}`;
    return (
      <BusyButton busy={busyKey === key} className={cls} onClick={() => void actions.createRemediation(a.issueKey, a.pageId)}>
        {busyKey === key ? 'Creating…' : a.label}
      </BusyButton>
    );
  }
  const key = `ticket:${a.issueKey}`;
  return (
    <BusyButton busy={busyKey === key} className={cls} onClick={() => void actions.resyncTicket(a.issueKey)}>
      {busyKey === key ? 'Scanning…' : a.label}
    </BusyButton>
  );
}
