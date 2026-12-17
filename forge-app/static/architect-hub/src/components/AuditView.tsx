import React from 'react';
import type { HubOverviewResponse, HubWaiverAuditItem } from '../../../../src/shared/types';
import type { HubActions } from '../hooks/useHub';
import { shortDate, specCode } from './ui';

function waiverStatus(w: HubWaiverAuditItem): { text: string; cls: string } {
  if (w.isExpired) return { text: `Expired ${shortDate(w.expiresAt)}`, cls: 'sg-level-warn' };
  if (!w.expiresAt) return { text: 'No expiry', cls: 'sg-muted' };
  const days = Math.ceil((new Date(w.expiresAt).getTime() - Date.now()) / 86400000);
  if (!Number.isFinite(days)) return { text: `Until ${shortDate(w.expiresAt)}`, cls: 'sg-subtle' };
  return { text: days <= 0 ? 'Expires today' : `${days} days left`, cls: days <= 3 ? 'sg-level-warn' : 'sg-subtle' };
}

const VERDICT: Record<'PASSED' | 'FAILED' | 'PARTIAL', string> = { PASSED: 'ok', FAILED: 'block', PARTIAL: 'warn' };

export function AuditView({
  data,
  actions,
  onShowReport,
}: {
  data: HubOverviewResponse;
  actions: HubActions;
  onShowReport: () => void;
}) {
  const waivers = [...data.waivers].sort((a, b) => Number(b.isExpired) - Number(a.isExpired));
  const expired = waivers.filter((w) => w.isExpired).length;
  const maxHot = Math.max(1, ...data.waiverHotspots.map((h) => h.waiverCount));

  return (
    <div className="sg-audit">
      <section aria-labelledby="sg-waivers">
        <div className="sg-page-head" style={{ paddingTop: 20 }}>
          <h1 id="sg-waivers" className="sg-page-title">Waivers</h1>
          <button type="button" className="sg-btn small" onClick={onShowReport}>
            Governance report
          </button>
        </div>
        <div className="sg-stat-strip">
          <div><strong>{data.ruleStats.activeRulesEnforced}</strong>rules enforced</div>
          <div><strong>{data.ruleStats.waivedRulesCount}</strong>waived</div>
          <div><strong>{data.ruleStats.customRulesCount}</strong>custom ticket rules</div>
          <div><strong>{data.ruleStats.agentChecksPassed}</strong>agent checks passed</div>
        </div>
        {waivers.length === 0 ? (
          <div className="sg-empty" style={{ margin: '40px auto' }}>
            <h2>No waivers yet</h2>
            <p>When someone waives a rule on a ticket, the reason, owner and expiry show up here.</p>
          </div>
        ) : (
          <>
            <div className="sg-muted" style={{ fontSize: 12, padding: '0 24px 10px' }}>
              {waivers.length} waivers{expired > 0 ? ` · ${expired} expired` : ''} · each one has a reason and an owner
            </div>
            {waivers.map((w, i) => {
              const st = waiverStatus(w);
              return (
                <div key={`${w.issueKey}-${w.pageId}-${i}`} className={`sg-waiver${w.isExpired ? ' expired' : ''}`}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                    <button type="button" className="sg-link sg-mono" style={{ fontSize: 12 }} onClick={() => actions.openTicket(w.issueKey)}>
                      {w.issueKey}
                    </button>
                    <span className="sg-mono sg-muted" style={{ fontSize: 11 }}>{specCode(w.docTitle) || 'Spec'}</span>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 }}>
                    <span className="sg-waiver-rule">
                      <span className={w.ruleType === 'MUST_NOT' ? 'sg-level-block' : 'sg-subtle'} style={{ fontWeight: 600 }}>
                        {w.ruleType === 'MUST_NOT' ? 'MUST NOT' : 'MUST'}
                      </span>{' '}
                      {w.ruleText}
                    </span>
                    <span className="sg-subtle" style={{ fontSize: 12.5 }}>“{w.reason}”</span>
                    <span className="sg-muted" style={{ fontSize: 11.5 }}>
                      {w.waivedBy} · {shortDate(w.waivedAt)}
                      {w.followUpIssueKey && (
                        <>
                          {' · follow-up '}
                          <button type="button" className="sg-link" onClick={() => actions.openTicket(w.followUpIssueKey!)}>
                            {w.followUpIssueKey}
                          </button>
                        </>
                      )}
                    </span>
                  </div>
                  <div className={st.cls} style={{ textAlign: 'right', fontSize: 12, fontWeight: 500 }}>{st.text}</div>
                </div>
              );
            })}
          </>
        )}
      </section>

      <div className="sg-audit-side">
        <section aria-labelledby="sg-hot">
          <div className="sg-side-head">
            <h2 id="sg-hot">Most-waived rules</h2>
            <div className="sg-muted" style={{ fontSize: 12 }}>A rule waived again and again is a spec to revisit.</div>
          </div>
          {data.waiverHotspots.length === 0 ? (
            <div className="sg-side-row sg-muted" style={{ fontSize: 12 }}>No rule has been waived more than once.</div>
          ) : (
            data.waiverHotspots.map((h) => (
              <div key={`${h.pageId}-${h.ruleKey}`} className="sg-side-row">
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 12.5 }}>
                  <span style={{ minWidth: 0 }}>
                    <span className="sg-mono sg-muted" style={{ fontSize: 11.5 }}>{specCode(h.docTitle) || 'Spec'}</span>{' '}
                    {h.ruleType === 'MUST_NOT' ? 'Must not' : 'Must'} {h.ruleText}
                  </span>
                  <span className="sg-mono" style={{ fontWeight: 600 }}>{h.waiverCount}</span>
                </div>
                <div className="sg-bar" style={{ height: 4, margin: '6px 0 4px' }} aria-hidden="true">
                  <span style={{ width: `${(h.waiverCount / maxHot) * 100}%`, background: 'var(--sg-text-subtle)' }} />
                </div>
                <div className="sg-muted" style={{ fontSize: 11.5 }}>
                  {h.ticketKeys.join(', ')}
                  {h.expiredCount > 0 ? ` · ${h.expiredCount} expired` : ''}
                </div>
              </div>
            ))
          )}
        </section>

        <section aria-labelledby="sg-reports">
          <div className="sg-side-head">
            <h2 id="sg-reports">Coding agent reports</h2>
            <div className="sg-muted" style={{ fontSize: 12 }}>Sent through the SpecGuard MCP server.</div>
          </div>
          {data.complianceReports.length === 0 ? (
            <div className="sg-side-row sg-muted" style={{ fontSize: 12 }}>
              No agent has submitted a report yet. Agents call <code className="sg-mono">mcp-submit-compliance-report</code> when they finish.
            </div>
          ) : (
            data.complianceReports.map((r, i) => (
              <div key={`${r.issueKey}-${i}`} className="sg-report-row">
                <button type="button" className="sg-link sg-mono" style={{ fontSize: 12, width: 56, flex: 'none' }} onClick={() => actions.openTicket(r.issueKey)}>
                  {r.issueKey}
                </button>
                <span style={{ flex: 1, minWidth: 0, fontSize: 12.5 }} className="sg-subtle" title={r.summary}>
                  {r.agentName} · {r.passCount} passed
                  {r.failCount > 0 ? ` · ${r.failCount} failed` : ''}
                  {r.waivedCount > 0 ? ` · ${r.waivedCount} waived` : ''}
                </span>
                <span className={`sg-badge ${VERDICT[r.overallStatus]}`}>{r.overallStatus}</span>
                <span className="sg-muted sg-num" style={{ fontSize: 12, width: 48, textAlign: 'right' }}>{shortDate(r.submittedAt)}</span>
              </div>
            ))
          )}
        </section>
      </div>
    </div>
  );
}
