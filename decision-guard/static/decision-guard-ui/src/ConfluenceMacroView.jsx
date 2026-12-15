import React, { useEffect, useState } from 'react';
import { invoke } from '@forge/bridge';
import { IconAlert, IconCheck, IconShield } from './Icons';

export default function ConfluenceMacroView() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    invoke('getMacroData')
      .then(setData)
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="dg-spinner-wrap">
        <div className="dg-spinner" />
      </div>
    );
  }

  const dec = data?.decision;
  const issues = data?.affectedIssues || [];
  const blast = data?.blastRadius;

  if (!dec) {
    return (
      <div className="dg-surface">
        <div className="dg-meta-row">
          <IconShield size={16} />
          <strong>DecisionGuard Live Status</strong>
        </div>
        <p style={{ fontSize: 12.5, color: '#626f86', margin: '8px 0 0' }}>
          No matching DecisionGuard record linked to this Confluence page yet. Add the
          label <code>decision-guard</code> to auto-sync this page to Jira &amp; MCP.
        </p>
      </div>
    );
  }

  return (
    <div className="dg-surface" style={{ borderLeft: '3px solid #0c66e4' }}>
      <div className="dg-card-top">
        <div className="dg-meta-row">
          <IconShield size={16} />
          <strong>DecisionGuard Live Jira Status</strong>
          <span className="dg-id">{dec.id}</span>
          <span
            className={`dg-lozenge ${
              dec.status === 'Active' ? 'loz-active' : 'loz-superseded'
            }`}
          >
            {dec.status}
          </span>
          {blast && (
            <span className="dg-lozenge loz-api tabular">
              Blast Radius R(d): {blast.riskScore}
            </span>
          )}
        </div>
        <span className="dg-lozenge loz-architecture tabular">
          {issues.length} Jira Ticket{issues.length !== 1 ? 's' : ''}
        </span>
      </div>

      {issues.length === 0 ? (
        <p style={{ fontSize: 12.5, color: '#626f86', margin: '10px 0 0' }}>
          No Jira tickets currently reference {dec.id}. New tickets matching this spec will
          appear here automatically.
        </p>
      ) : (
        <div className="dg-list" style={{ marginTop: 12 }}>
          {issues.map((iss) => {
            const isConf = (iss.conflicts || []).includes(dec.id);
            return (
              <div key={iss.key} className="dg-audit-row">
                <div className="dg-meta-row">
                  <span className="dg-id">{iss.key}</span>
                  <span style={{ fontSize: 13, fontWeight: 500 }}>{iss.summary}</span>
                </div>
                <span
                  className={`dg-lozenge ${isConf ? 'loz-security' : 'loz-active'}`}
                >
                  {isConf ? <IconAlert size={11} /> : <IconCheck size={11} />}
                  {isConf ? 'Conflict' : 'Compliant'}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
