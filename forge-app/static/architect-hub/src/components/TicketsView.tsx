import React, { useMemo, useState } from 'react';
import type { HubTicketSummary } from '../../../../src/shared/types';
import { ticketLevel, ticketTag } from '../lib/health';
import type { HubActions } from '../hooks/useHub';
import { BusyButton, Mark, SearchIcon, relativeTime, specCode } from './ui';

type Filter = 'ALL' | 'ACTION' | 'OK';

const JQL: Record<Filter, string> = {
  ALL: 'specguardStatus IS NOT EMPTY',
  ACTION: 'specguardStatus IN (CONFLICT, SHIPPED_DRIFT, EXPIRED_WAIVER, DRIFT)',
  OK: 'specguardStatus IN (COMPLIANT, VERIFIED)',
};

function reportLabel(t: HubTicketSummary): { text: string; cls: string } {
  if (t.complianceOutdated) return { text: 'Outdated', cls: 'sg-level-block' };
  switch (t.complianceStatus) {
    case 'PASSED':
      return { text: 'Passed', cls: 'sg-level-ok' };
    case 'FAILED':
      return { text: 'Failed', cls: 'sg-level-block' };
    case 'PARTIAL':
      return { text: 'Partial', cls: 'sg-level-warn' };
    default:
      return { text: 'Not reported', cls: 'sg-muted' };
  }
}

function gateLabel(t: HubTicketSummary): { text: string; cls: string } {
  const level = ticketLevel(t);
  if (t.issueStatusCategory === 'done') return { text: 'Shipped', cls: 'sg-subtle' };
  if (level === 'block') return { text: 'Blocked', cls: 'sg-level-block' };
  if (t.expiredWaiverCount > 0) return { text: 'Blocks next move', cls: 'sg-level-warn' };
  return { text: 'Open', cls: 'sg-subtle' };
}

export function TicketsView({
  tickets,
  actions,
  busyKey,
}: {
  tickets: HubTicketSummary[];
  actions: HubActions;
  busyKey: string | null;
}) {
  const [filter, setFilter] = useState<Filter>('ALL');
  const [query, setQuery] = useState('');
  const [copied, setCopied] = useState(false);

  const counts = useMemo(() => {
    const action = tickets.filter((t) => ticketLevel(t) !== 'ok').length;
    return { ALL: tickets.length, ACTION: action, OK: tickets.length - action };
  }, [tickets]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const rank = { block: 0, warn: 1, ok: 2 };
    return tickets
      .filter((t) => {
        const lv = ticketLevel(t);
        if (filter === 'ACTION' && lv === 'ok') return false;
        if (filter === 'OK' && lv !== 'ok') return false;
        if (!q) return true;
        return (
          t.issueKey.toLowerCase().includes(q) ||
          (t.issueSummary ?? '').toLowerCase().includes(q) ||
          t.linkedSpecs.some((s) => s.title.toLowerCase().includes(q))
        );
      })
      .sort((a, b) => rank[ticketLevel(a)] - rank[ticketLevel(b)]);
  }, [tickets, filter, query]);

  const copyJql = async () => {
    try {
      await navigator.clipboard.writeText(JQL[filter]);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div style={{ flex: 1 }}>
      <div className="sg-toolbar">
        <h1 className="sg-page-title">Tickets</h1>
        <div className="sg-segment small" role="group" aria-label="Show">
          {(['ALL', 'ACTION', 'OK'] as Filter[]).map((f) => (
            <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}>
              {f === 'ALL' ? 'All' : f === 'ACTION' ? 'Needs action' : 'Compliant'}{' '}
              <span className="sg-mono">{counts[f]}</span>
            </button>
          ))}
        </div>
        <label className="sg-search">
          <SearchIcon />
          <span className="sg-sr">Filter tickets</span>
          <input type="search" value={query} placeholder="Filter by key, summary or spec" onChange={(e) => setQuery(e.target.value)} />
        </label>
        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8, fontSize: 12 }} className="sg-muted">
          <span>Same list in Jira</span>
          <code className="sg-code">{JQL[filter]}</code>
          <button type="button" className="sg-btn small" onClick={() => void copyJql()}>
            {copied ? 'Copied' : 'Copy JQL'}
          </button>
        </div>
      </div>

      {rows.length === 0 ? (
        <div className="sg-empty">
          <h2>{tickets.length === 0 ? 'No tracked tickets yet' : 'No tickets match'}</h2>
          <p>
            {tickets.length === 0
              ? 'Open any Jira ticket, or run 1-Click Full Demo Setup in Project Settings.'
              : 'Try another filter or clear the search.'}
          </p>
        </div>
      ) : (
        <div className="sg-table-wrap">
          <table className="sg-table">
            <thead>
              <tr>
                <th scope="col" style={{ width: '38%' }}>Ticket</th>
                <th scope="col" style={{ width: '13%' }}>Health</th>
                <th scope="col" style={{ width: '17%' }}>Specs</th>
                <th scope="col" style={{ width: '10%' }}>Agent report</th>
                <th scope="col" style={{ width: '10%' }}>Workflow gate</th>
                <th scope="col" style={{ width: '12%' }}>Synced</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((t) => {
                const lv = ticketLevel(t);
                const report = reportLabel(t);
                const gate = gateLabel(t);
                return (
                  <tr key={t.issueKey} className={lv === 'block' ? 'block' : undefined}>
                    <th scope="row" style={{ fontWeight: 400 }}>
                      <div className="sg-cell-ticket">
                        <span className="sg-mono sg-subtle" style={{ fontSize: 11.5 }}>
                          <button type="button" className="sg-link" onClick={() => actions.openTicket(t.issueKey)}>
                            {t.issueKey}
                          </button>{' '}
                          <span className="sg-muted" style={{ fontFamily: 'var(--sg-font)' }}>
                            · {t.issueStatusName ?? t.projectKey}
                          </span>
                        </span>
                        <span className="title">{t.issueSummary ?? t.issueKey}</span>
                      </div>
                    </th>
                    <td>
                      <span className={`sg-health sg-level-${lv}`}>
                        <Mark level={lv} />
                        {ticketTag(t)}
                      </span>
                    </td>
                    <td>
                      <div className="sg-mono sg-subtle" style={{ fontSize: 11.5 }} title={t.linkedSpecs.map((s) => s.title).join('\n')}>
                        {[...t.linkedSpecs]
                          .sort((a, b) => Number(b.isConflict) - Number(a.isConflict) || Number(b.isOutdated) - Number(a.isOutdated))
                          .slice(0, 3)
                          .map((s, i) => (
                            <span key={s.pageId} className={s.isConflict ? 'sg-level-block' : s.isOutdated ? 'sg-level-warn' : undefined}>
                              {i > 0 ? ', ' : ''}
                              {specCode(s.title) || s.title}
                            </span>
                          ))}
                        {t.linkedSpecs.length > 3 && <span className="sg-muted"> +{t.linkedSpecs.length - 3}</span>}
                      </div>
                      <div className="sg-muted" style={{ fontSize: 11 }}>
                        {t.waivedRuleCount > 0 ? `${t.waivedRuleCount} waived` : `${t.linkedSpecCount} linked`}
                        {t.expiredWaiverCount > 0 ? ` · ${t.expiredWaiverCount} expired` : ''}
                      </div>
                    </td>
                    <td className={report.cls} style={{ fontSize: 12.5 }}>{report.text}</td>
                    <td className={gate.cls} style={{ fontSize: 12.5 }}>{gate.text}</td>
                    <td>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                        <span className="sg-muted sg-num" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>{relativeTime(t.lastSyncedAt)}</span>
                        <BusyButton
                          busy={busyKey === `ticket:${t.issueKey}`}
                          className="sg-btn small ghost"
                          label={`Re-scan ${t.issueKey}`}
                          onClick={() => void actions.resyncTicket(t.issueKey)}
                        >
                          {busyKey === `ticket:${t.issueKey}` ? 'Scanning…' : 'Re-scan'}
                        </BusyButton>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
