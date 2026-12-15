import React, { useEffect, useState } from 'react';
import { invoke, rovo } from '@forge/bridge';
import {
  IconAlert,
  IconCheck,
  IconCopy,
  IconPlus,
  IconRefresh,
  IconShield,
  IconSparkles,
  IconTerminal,
  IconX
} from './Icons';

const lozengeClass = (cat) => {
  switch (cat) {
    case 'Security':
      return 'loz-security';
    case 'Architecture':
      return 'loz-architecture';
    case 'Business Rule':
      return 'loz-business';
    case 'API Contract':
      return 'loz-api';
    default:
      return 'loz-architecture';
  }
};

export default function IssuePanelView() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState('linked');
  const [copied, setCopied] = useState(false);
  const [rovoMsg, setRovoMsg] = useState(null);

  const load = async () => {
    setLoading(true);
    try {
      const res = await invoke('getIssueContext');
      setData(res);
      if (
        (res?.linkedDecisions || []).length === 0 &&
        (res?.suggestedDecisions || []).length > 0
      ) {
        setTab('suggested');
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleLink = async (decisionId) => {
    setBusy(true);
    try {
      const res = await invoke('linkDecision', { decisionId });
      setData(res);
    } finally {
      setBusy(false);
    }
  };

  const handleUnlink = async (decisionId) => {
    setBusy(true);
    try {
      const res = await invoke('unlinkDecision', { decisionId });
      setData(res);
    } finally {
      setBusy(false);
    }
  };

  const handleAutoLinkAll = async () => {
    const ids = (data?.suggestedDecisions || []).map((s) => s.decision.id);
    if (!ids.length) return;
    setBusy(true);
    try {
      const res = await invoke('autoLinkSuggested', { decisionIds: ids });
      setData(res);
      setTab('linked');
    } finally {
      setBusy(false);
    }
  };

  const handleDeepRovoReview = async () => {
    const issueKey = data?.issue?.key;
    if (!issueKey) return;
    try {
      await rovo.open({
        type: 'forge',
        agentKey: 'decision-guard-agent',
        agentName: 'DecisionGuard Architect',
        prompt: `Audit Jira ticket ${issueKey} using get-ticket-context and search-decisions. Detect any explicit or semantic conflicts against Active decisions, link relevant decisions with link-decision-to-ticket, and summarize the required guardrails.`
      });
      setRovoMsg(`Opened Rovo Architect for ${issueKey}.`);
    } catch (err) {
      setRovoMsg(`Could not open Rovo: ${err?.message || 'unavailable'}`);
    }
  };

  const handleCopyMcp = () => {
    const json = JSON.stringify(data?.mcpContextPack || {}, null, 2);
    navigator.clipboard?.writeText(json).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  };

  if (loading) {
    return (
      <div className="dg-spinner-wrap">
        <div className="dg-spinner" />
      </div>
    );
  }

  if (!data || data.error) {
    return (
      <div className="dg-alert dg-alert-error">
        <div className="dg-alert-head">
          <span className="dg-alert-title">
            <IconAlert size={15} />
            {data?.error || 'Could not load ticket context'}
          </span>
        </div>
      </div>
    );
  }

  const {
    issue,
    linkedDecisions = [],
    suggestedDecisions = [],
    conflicts = [],
    mcpContextPack,
    allDecisions = []
  } = data;

  const linkedIds = new Set(linkedDecisions.map((d) => d.id));
  const unlinkedActive = allDecisions.filter(
    (d) => d.status === 'Active' && !linkedIds.has(d.id)
  );
  const activeLinkedCount = linkedDecisions.filter((d) => d.status === 'Active').length;

  return (
    <div className="dg-panel">
      {/* Compact Native Header */}
      <div className="dg-toolbar">
        <div className="dg-meta-row">
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontWeight: 700,
              fontSize: 13
            }}
          >
            <IconShield size={15} />
            DecisionGuard
          </span>
          <span className="dg-lozenge loz-active tabular">
            <span className="dg-status-dot" />
            {activeLinkedCount} Active
          </span>
          {conflicts.length > 0 && (
            <span className="dg-lozenge loz-security tabular">
              <IconAlert size={11} />
              {conflicts.length} Conflict{conflicts.length > 1 ? 's' : ''}
            </span>
          )}
        </div>

        <div className="dg-actions">
          <button
            className="dg-btn dg-btn-subtle dg-btn-sm dg-btn-icon"
            title="Refresh"
            onClick={load}
            disabled={busy}
          >
            <IconRefresh size={13} />
          </button>
          <button
            className="dg-btn dg-btn-rovo dg-btn-sm"
            onClick={handleDeepRovoReview}
            disabled={busy}
          >
            <IconSparkles size={13} />
            Review with Rovo
          </button>
        </div>
      </div>

      {rovoMsg && (
        <div className="dg-alert dg-alert-info">
          <div className="dg-alert-head">
            <span style={{ fontWeight: 500 }}>{rovoMsg}</span>
            <button
              className="dg-btn dg-btn-ghost dg-btn-sm dg-btn-icon"
              onClick={() => setRovoMsg(null)}
            >
              <IconX size={13} />
            </button>
          </div>
        </div>
      )}

      {/* Crisp Conflict Banner */}
      {conflicts.length > 0 && (
        <div className="dg-alert dg-alert-error">
          <div className="dg-alert-head">
            <span className="dg-alert-title">
              <IconAlert size={15} />
              {conflicts.length} Decision Conflict{conflicts.length > 1 ? 's' : ''} Detected
            </span>
          </div>
          <div className="dg-rules" style={{ marginTop: 2 }}>
            {conflicts.map((c) => (
              <div
                key={c.decisionId}
                style={{
                  fontSize: 12.5,
                  paddingTop: 6,
                  borderTop: '1px solid rgba(201, 55, 44, 0.14)'
                }}
              >
                <div>
                  <strong>{c.decisionId}:</strong> {c.reason}
                </div>
                <div style={{ marginTop: 3, color: '#164b35', fontWeight: 600 }}>
                  Required: {c.requiredFix}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Native Underline Tabs */}
      <div className="dg-tabs-bar">
        <nav className="dg-tabs">
          <button
            className={`dg-tab ${tab === 'linked' ? 'active' : ''}`}
            onClick={() => setTab('linked')}
          >
            Linked
            <span className="dg-tab-count tabular">{linkedDecisions.length}</span>
          </button>
          <button
            className={`dg-tab ${tab === 'suggested' ? 'active' : ''}`}
            onClick={() => setTab('suggested')}
          >
            Suggested
            <span className="dg-tab-count tabular">{suggestedDecisions.length}</span>
          </button>
          <button
            className={`dg-tab ${tab === 'mcp' ? 'active' : ''}`}
            onClick={() => setTab('mcp')}
          >
            <IconTerminal size={13} />
            MCP Payload
          </button>
          <button
            className={`dg-tab ${tab === 'all' ? 'active' : ''}`}
            onClick={() => setTab('all')}
          >
            All
            <span className="dg-tab-count tabular">{unlinkedActive.length}</span>
          </button>
        </nav>
      </div>

      {tab === 'linked' && (
        <div className="dg-list">
          {linkedDecisions.length === 0 ? (
            <div className="dg-empty">
              <span>
                No decisions linked to <strong>{issue?.key}</strong> yet.
              </span>
            </div>
          ) : (
            linkedDecisions.map((dec) => (
              <article
                key={dec.id}
                className={`dg-card ${dec.status !== 'Active' ? 'is-superseded' : ''}`}
                style={{ padding: '12px 14px' }}
              >
                <div className="dg-card-top">
                  <div className="dg-meta-row">
                    <span className="dg-id">{dec.id}</span>
                    <span className={`dg-lozenge ${lozengeClass(dec.category)}`}>
                      {dec.category}
                    </span>
                    <span
                      className={`dg-lozenge ${
                        dec.status === 'Active' ? 'loz-active' : 'loz-superseded'
                      }`}
                    >
                      {dec.status}
                    </span>
                  </div>
                  <button
                    className="dg-btn dg-btn-ghost dg-btn-sm"
                    onClick={() => handleUnlink(dec.id)}
                    disabled={busy}
                  >
                    Unlink
                  </button>
                </div>
                <h4 className="dg-card-title" style={{ fontSize: 13.5 }}>
                  {dec.title}
                </h4>
                <p className="dg-card-summary" style={{ fontSize: 12.5 }}>
                  {dec.summary}
                </p>
                <div className="dg-rules" style={{ marginTop: 8 }}>
                  {(dec.dos || []).map((item, i) => (
                    <div key={`do-${i}`} className="dg-rule dg-rule-do">
                      <span className="dg-rule-icon">
                        <IconCheck size={12} />
                      </span>
                      <span>{item}</span>
                    </div>
                  ))}
                  {(dec.donts || []).map((item, i) => (
                    <div key={`dont-${i}`} className="dg-rule dg-rule-dont">
                      <span className="dg-rule-icon">
                        <IconX size={12} />
                      </span>
                      <span>{item}</span>
                    </div>
                  ))}
                </div>
              </article>
            ))
          )}
        </div>
      )}

      {tab === 'suggested' && (
        <div className="dg-list">
          {suggestedDecisions.length === 0 ? (
            <div className="dg-empty">
              <span>All matched decisions are already linked.</span>
            </div>
          ) : (
            <>
              <div className="dg-toolbar">
                <span style={{ fontSize: 12, color: '#626f86' }}>
                  Auto-matched from {issue?.key}
                </span>
                <button
                  className="dg-btn dg-btn-primary dg-btn-sm"
                  onClick={handleAutoLinkAll}
                  disabled={busy}
                >
                  <IconPlus size={13} />
                  Link All ({suggestedDecisions.length})
                </button>
              </div>
              {suggestedDecisions.map(({ decision, matchedKeywords }) => (
                <article
                  key={decision.id}
                  className="dg-card"
                  style={{ padding: '12px 14px' }}
                >
                  <div className="dg-card-top">
                    <div className="dg-meta-row">
                      <span className="dg-id">{decision.id}</span>
                      <span className={`dg-lozenge ${lozengeClass(decision.category)}`}>
                        {decision.category}
                      </span>
                    </div>
                    <button
                      className="dg-btn dg-btn-primary dg-btn-sm"
                      onClick={() => handleLink(decision.id)}
                      disabled={busy}
                    >
                      <IconPlus size={12} />
                      Link
                    </button>
                  </div>
                  <h4 className="dg-card-title" style={{ fontSize: 13.5 }}>
                    {decision.title}
                  </h4>
                  <p className="dg-card-summary" style={{ fontSize: 12.5 }}>
                    {decision.summary}
                  </p>
                  <div className="dg-tags">
                    {matchedKeywords.map((kw) => (
                      <span key={kw} className="dg-tag match">
                        {kw}
                      </span>
                    ))}
                  </div>
                </article>
              ))}
            </>
          )}
        </div>
      )}

      {tab === 'mcp' && (
        <div className="dg-list">
          {mcpContextPack?.optimizationTelemetry && (
            <div className="dg-alert dg-alert-info">
              <div className="dg-alert-head">
                <span className="dg-alert-title">
                  BM25 + 0/1 Knapsack DP Context Compiler
                </span>
                <span className="dg-lozenge loz-active tabular">
                  {mcpContextPack.optimizationTelemetry.tokenSavingsPct}% Tokens Saved
                </span>
              </div>
              <div style={{ fontSize: 12 }} className="tabular">
                Compressed{' '}
                <strong>{mcpContextPack.optimizationTelemetry.corpusTokens}</strong> corpus
                tokens →{' '}
                <strong>{mcpContextPack.optimizationTelemetry.compiledTokens}</strong>{' '}
                optimal tokens ({mcpContextPack.optimizationTelemetry.decisionsSelected}/
                {mcpContextPack.optimizationTelemetry.decisionsEvaluated} decisions selected
                within {mcpContextPack.optimizationTelemetry.tokenBudget}-token budget).
              </div>
            </div>
          )}
          <div className="dg-code-box">
            <div className="dg-code-bar">
              <span>rovo:mcp · get-ticket-context("{issue?.key}")</span>
              <button
                className="dg-btn dg-btn-ghost dg-btn-sm"
                style={{ color: '#e6edf3' }}
                onClick={handleCopyMcp}
              >
                {copied ? <IconCheck size={13} /> : <IconCopy size={13} />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
            <pre className="dg-code-pre">{JSON.stringify(mcpContextPack, null, 2)}</pre>
          </div>
        </div>
      )}

      {tab === 'all' && (
        <div className="dg-list">
          {unlinkedActive.length === 0 ? (
            <div className="dg-empty">
              <span>All active decisions are already linked.</span>
            </div>
          ) : (
            unlinkedActive.map((dec) => (
              <div key={dec.id} className="dg-audit-row">
                <div>
                  <div className="dg-meta-row">
                    <span className="dg-id">{dec.id}</span>
                    <span className={`dg-lozenge ${lozengeClass(dec.category)}`}>
                      {dec.category}
                    </span>
                  </div>
                  <div style={{ fontWeight: 600, fontSize: 13, marginTop: 4 }}>
                    {dec.title}
                  </div>
                </div>
                <button
                  className="dg-btn dg-btn-subtle dg-btn-sm"
                  onClick={() => handleLink(dec.id)}
                  disabled={busy}
                >
                  <IconPlus size={12} />
                  Link
                </button>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
