import React, { useEffect, useRef, useState } from 'react';
import { invoke, rovo } from '@forge/bridge';
import DecisionMap from './DecisionMap';
import {
  IconAlert,
  IconArrowSwap,
  IconCheck,
  IconEdit,
  IconFile,
  IconGitBranch,
  IconLayers,
  IconPlus,
  IconRefresh,
  IconSearch,
  IconShield,
  IconSparkles,
  IconTerminal,
  IconTrash,
  IconUndo,
  IconUpload,
  IconX,
  IconZap
} from './Icons';

const CATEGORIES = ['ALL', 'Security', 'Architecture', 'Business Rule', 'API Contract'];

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

function ComplianceRing({ score }) {
  const radius = 19;
  const circ = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, score));
  const offset = circ - (clamped / 100) * circ;
  const color = clamped >= 80 ? '#1f845a' : clamped >= 50 ? '#e2b203' : '#c9372c';

  return (
    <svg className="dg-ring" viewBox="0 0 48 48">
      <circle
        cx="24"
        cy="24"
        r={radius}
        fill="none"
        stroke="rgba(9, 30, 66, 0.08)"
        strokeWidth="4.5"
      />
      <circle
        cx="24"
        cy="24"
        r={radius}
        fill="none"
        stroke={color}
        strokeWidth="4.5"
        strokeLinecap="round"
        strokeDasharray={circ}
        strokeDashoffset={offset}
        transform="rotate(-90 24 24)"
      />
    </svg>
  );
}

export default function HubView() {
  const [mainTab, setMainTab] = useState('library'); // 'library' | 'map' | 'dashboard' | 'audit' | 'settings'
  const [decisions, setDecisions] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [dashboard, setDashboard] = useState(null);
  const [settings, setSettings] = useState({
    commentMode: 'all',
    autoLabelJira: true,
    includeDecisionIdLabels: true,
    autoLinkConfluence: true,
    autoPublishConfluence: true,
    mcpTokenBudget: 900,
    confluenceRootTitle: 'DecisionGuard Specs'
  });
  const [rovoPrompt, setRovoPrompt] = useState('');
  const [chatOpen, setChatOpen] = useState(false);
  const [chatMessages, setChatMessages] = useState([]);
  const [chatInput, setChatInput] = useState('');
  const [chatBusy, setChatBusy] = useState(false);
  const [rovoAvailable, setRovoAvailable] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [filterCat, setFilterCat] = useState('ALL');
  const [search, setSearch] = useState('');
  const [banner, setBanner] = useState(null);

  // Inline Edit Mode in Detail Pane
  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState({});

  // Slide-over drawer
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState('import');
  const [dragging, setDragging] = useState(false);
  const [files, setFiles] = useState([]);
  const [pastedMd, setPastedMd] = useState('');
  const [importCat, setImportCat] = useState('AUTO');
  const fileInputRef = useRef(null);

  // Confluence import
  const [confState, setConfState] = useState({
    loaded: false,
    available: false,
    pages: [],
    message: ''
  });

  // Blast Radius Auto-Migration
  const [migratingId, setMigratingId] = useState(null);
  const [replacementId, setReplacementId] = useState('');
  const [migrationLoading, setMigrationLoading] = useState(false);
  const [migrationReport, setMigrationReport] = useState(null);

  // Manual form
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Architecture');
  const [summary, setSummary] = useState('');
  const [tags, setTags] = useState('');
  const [dos, setDos] = useState('');
  const [donts, setDonts] = useState('');
  const [forbiddenTerms, setForbiddenTerms] = useState('');

  const loadAll = async () => {
    setLoading(true);
    try {
      const [decRes, dashRes, setRes] = await Promise.all([
        invoke('getDecisions'),
        invoke('getDashboard'),
        invoke('getSettings')
      ]);
      const list = decRes?.decisions || [];
      setDecisions(list);
      setDashboard(dashRes || null);
      if (setRes) setSettings(setRes);
      setSelectedId((prev) =>
        prev && list.some((d) => d.id === prev) ? prev : list[0]?.id || null
      );
    } finally {
      setLoading(false);
    }
  };

  const handleSaveSetting = async (patch) => {
    const optimistic = { ...settings, ...patch };
    setSettings(optimistic);
    setBusy(true);
    try {
      const saved = await invoke('saveSettings', optimistic);
      setSettings(saved || optimistic);
      setBanner({
        type: 'success',
        text: 'Automation settings saved — active immediately for Jira triggers, Confluence sync, and Forge MCP.'
      });
    } finally {
      setBusy(false);
    }
  };

  const handleAskRovoCommand = async (customPrompt) => {
    const promptText = (customPrompt || rovoPrompt || chatInput || '').trim();
    if (!promptText) return;

    // On Rovo-enabled sites (like one-atlas-hrav / judges' sites), open real Atlassian Rovo directly!
    if (rovoAvailable && !chatOpen) {
      setRovoPrompt('');
      try {
        await rovo.open({
          type: 'forge',
          agentKey: 'decision-guard-agent',
          agentName: 'DecisionGuard Architect',
          prompt: promptText
        });
        return;
      } catch (err) {
        // Fall through to built-in Architect Chat Drawer if Rovo open fails
      }
    }

    setChatOpen(true);
    setRovoPrompt('');
    setChatInput('');
    const nextHistory = [...chatMessages, { role: 'user', text: promptText }];
    setChatMessages(nextHistory);
    setChatBusy(true);

    try {
      const res = await invoke('chatWithArchitect', {
        message: promptText,
        history: chatMessages,
        selectedDecisionId: selectedDecision?.id || null
      });
      setChatMessages([
        ...nextHistory,
        {
          role: 'assistant',
          text: res?.reply || 'Done.',
          actionsTaken: res?.actionsTaken || []
        }
      ]);
      if (res?.decisions) {
        setDecisions(res.decisions);
        loadAll();
      }
    } catch (err) {
      setChatMessages([
        ...nextHistory,
        {
          role: 'assistant',
          text: `Error: ${err?.message || 'Could not reach Architect backend.'}`
        }
      ]);
    } finally {
      setChatBusy(false);
    }
  };

  const handleOpenExternalRovo = async () => {
    const lastUser = [...chatMessages].reverse().find((m) => m.role === 'user');
    try {
      await rovo.open({
        type: 'forge',
        agentKey: 'decision-guard-agent',
        agentName: 'DecisionGuard Architect',
        prompt: lastUser?.text || 'Summarize our active DecisionGuard guardrails.'
      });
    } catch (err) {
      setBanner({
        type: 'warning',
        text: 'Atlassian Rovo side panel is not enabled on this dev site — you can continue chatting right here in Architect Chat!'
      });
    }
  };

  useEffect(() => {
    loadAll();
    rovo
      .isEnabled()
      .then((ok) => setRovoAvailable(Boolean(ok)))
      .catch(() => setRovoAvailable(false));
  }, []);

  const loadConfluence = async () => {
    setBusy(true);
    try {
      const res = await invoke('listConfluencePages');
      setConfState({
        loaded: true,
        available: !!res?.available,
        pages: res?.pages || [],
        message: res?.message || ''
      });
    } finally {
      setBusy(false);
    }
  };

  const handleImportConfluencePage = async (pageId) => {
    setBusy(true);
    try {
      const res = await invoke('importConfluencePage', {
        pageId,
        defaultCategory: importCat
      });
      if (res?.error) {
        setBanner({ type: 'warning', text: res.error });
      } else {
        setDecisions(res?.decisions || []);
        setDrawerOpen(false);
        setBanner({
          type: 'success',
          text: `Imported ${(res?.imported || []).length} decision(s) from Confluence page "${res?.pageTitle}".`
        });
        loadAll();
      }
    } finally {
      setBusy(false);
    }
  };

  const readSelectedFiles = async (fileList) => {
    const arr = Array.from(fileList || []);
    const read = [];
    for (const f of arr) {
      const text = await f.text();
      read.push({ name: f.name, content: text });
    }
    setFiles((prev) => [...prev, ...read]);
  };

  const handleDrop = async (e) => {
    e.preventDefault();
    setDragging(false);
    if (e.dataTransfer?.files?.length) {
      await readSelectedFiles(e.dataTransfer.files);
    }
  };

  const handleInstantParse = async () => {
    if (files.length === 0 && !pastedMd.trim()) {
      setBanner({ type: 'warning', text: 'Select a .md file or paste Markdown first.' });
      return;
    }
    setBusy(true);
    try {
      const res = await invoke('importMarkdown', {
        files: files.map((f) => ({ name: f.name, data: f.content })),
        markdown: pastedMd,
        defaultCategory: importCat
      });
      const count = res?.imported?.length || 0;
      const list = res?.decisions || [];
      setDecisions(list);
      if (res?.imported?.[0]?.id) setSelectedId(res.imported[0].id);
      setFiles([]);
      setPastedMd('');
      setDrawerOpen(false);
      setBanner({
        type: count > 0 ? 'success' : 'warning',
        text:
          count > 0
            ? `Imported ${count} structured decision(s): ${res.imported.map((d) => d.id).join(', ')}`
            : 'No headings detected. Try "Parse with Rovo AI" for unstructured notes.'
      });
      loadAll();
    } finally {
      setBusy(false);
    }
  };

  const handleParseWithRovo = async () => {
    const combined = [
      ...files.map((f) => `# Source File: ${f.name}\n\n${f.content}`),
      pastedMd.trim()
    ]
      .filter(Boolean)
      .join('\n\n---\n\n');

    if (!combined) {
      setBanner({ type: 'warning', text: 'Select a .md file or paste notes first.' });
      return;
    }

    setBusy(true);
    try {
      const staged = await invoke('stageUploadedDoc', {
        name: files[0]?.name || 'design-notes.md',
        content: combined
      });

      await rovo.open({
        type: 'forge',
        agentKey: 'decision-guard-agent',
        agentName: 'DecisionGuard Architect',
        prompt: `Read uploaded document "${staged.docId}" using get-uploaded-doc, extract every Architecture Decision, Business Rule, Security Constraint, and API Contract, and save each one to DecisionGuard using save-decision.`
      });

      setDrawerOpen(false);
      setBanner({
        type: 'info',
        text: `Opened Rovo Architect with ${staged.docId}. Refresh once Rovo finishes saving.`
      });
    } catch (err) {
      setBanner({
        type: 'warning',
        text: `Could not open Rovo automatically (${err?.message || 'unavailable'}). Use Instant Parse instead.`
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSeedDemoTickets = async () => {
    setBusy(true);
    setBanner({
      type: 'info',
      text: 'Creating 8 ShopFlow scenario tickets (4 compliant + 4 conflicting) on your Kanban board...'
    });
    try {
      const res = await invoke('seedDemoTickets');
      if (res?.error) {
        setBanner({ type: 'warning', text: res.error });
      } else {
        setBanner({
          type: 'success',
          text: `Created ${res.createdCount} tickets in ${res.projectKey}. Auto-Trigger is writing spec comments, Confluence links, and labels.`
        });
        setTimeout(() => {
          setMainTab('map');
          loadAll();
        }, 4500);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSyncConfluenceAndJira = async () => {
    setBusy(true);
    setBanner({
      type: 'info',
      text: 'Publishing all decisions to Confluence (with labels) & writing spec comments, links, and labels to all Jira tickets...'
    });
    try {
      const res = await invoke('syncConfluenceAndJira');
      setBanner({
        type: 'success',
        text: res?.queued
          ? 'Background Confluence & Jira sync started! Refresh in ~10 seconds to see Confluence links, labels, and spec comments live.'
          : `Published ${res?.publishedCount || 0} Confluence pages & synced ${res?.sync?.scanned || 0} Jira tickets!`
      });
      setTimeout(() => loadAll(), 6000);
    } finally {
      setBusy(false);
    }
  };

  const handleManualCreate = async (e) => {
    e.preventDefault();
    if (!title.trim() || !summary.trim()) {
      setBanner({ type: 'warning', text: 'Title and Summary are required.' });
      return;
    }
    setBusy(true);
    try {
      const res = await invoke('createDecision', {
        title,
        category,
        summary,
        tags,
        dos,
        donts,
        forbiddenTerms,
        status: 'Active'
      });
      setDecisions(res?.decisions || []);
      if (res?.created?.id) setSelectedId(res.created.id);
      setTitle('');
      setSummary('');
      setTags('');
      setDos('');
      setDonts('');
      setForbiddenTerms('');
      setDrawerOpen(false);
      setBanner({ type: 'success', text: `Saved ${res?.created?.id}.` });
      loadAll();
    } finally {
      setBusy(false);
    }
  };

  const startEdit = (dec) => {
    setEditForm({
      id: dec.id,
      title: dec.title || '',
      category: dec.category || 'Architecture',
      summary: dec.summary || '',
      tags: (dec.tags || []).join(', '),
      dos: (dec.dos || []).join('\n'),
      donts: (dec.donts || []).join('\n'),
      forbiddenTerms: (dec.forbiddenTerms || []).join(', ')
    });
    setEditing(true);
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await invoke('updateDecision', editForm);
      if (res?.error) {
        setBanner({ type: 'warning', text: res.error });
      } else {
        setDecisions(res.decisions || []);
        setEditing(false);
        setBanner({
          type: 'success',
          text: `Updated ${res.updated.id} to v${res.updated.version}.`
        });
        loadAll();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRunBlastRadius = async (oldId) => {
    setMigrationLoading(true);
    setMigrationReport(null);
    try {
      const res = await invoke('supersedeAndMigrate', {
        oldDecisionId: oldId,
        replacementDecisionId: replacementId || null
      });
      if (res?.error) {
        setBanner({ type: 'warning', text: res.error });
      } else {
        setDecisions(res.decisions || []);
        setMigrationReport(res);
        setMigratingId(null);
        setReplacementId('');
        const dashRes = await invoke('getDashboard');
        setDashboard(dashRes || null);
      }
    } finally {
      setMigrationLoading(false);
    }
  };

  const handleUndoMigration = async (migrationId) => {
    setBusy(true);
    try {
      const res = await invoke('undoMigration', { migrationId });
      if (res?.error) {
        setBanner({ type: 'warning', text: res.error });
      } else {
        setDecisions(res.decisions || []);
        setMigrationReport(null);
        setBanner({
          type: 'info',
          text: `Migration ${migrationId} rolled back — previous status and links restored.`
        });
        loadAll();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleReactivate = async (id) => {
    setBusy(true);
    try {
      const res = await invoke('toggleStatus', { id });
      setDecisions(res?.decisions || []);
      loadAll();
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id) => {
    setBusy(true);
    try {
      const res = await invoke('deleteDecision', { id });
      const list = res?.decisions || [];
      setDecisions(list);
      setEditing(false);
      if (selectedId === id) setSelectedId(list[0]?.id || null);
      loadAll();
    } finally {
      setBusy(false);
    }
  };

  const activeDecisions = decisions.filter((d) => d.status === 'Active');
  const supersededCount = decisions.length - activeDecisions.length;
  const complianceScore = dashboard?.complianceScore ?? 100;
  const auditLogs = dashboard?.auditLogs || [];
  const issueOverview = dashboard?.issueOverview || [];

  const filtered = decisions.filter((d) => {
    if (filterCat !== 'ALL' && d.category !== filterCat) return false;
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      d.id.toLowerCase().includes(q) ||
      d.title.toLowerCase().includes(q) ||
      d.summary.toLowerCase().includes(q) ||
      (d.tags || []).some((t) => t.toLowerCase().includes(q))
    );
  });

  const selectedDecision =
    decisions.find((d) => d.id === selectedId) || filtered[0] || null;

  const linkedIssuesForSelected = selectedDecision
    ? issueOverview.filter(
        (iss) =>
          (iss.linkedIds || []).includes(selectedDecision.id) ||
          (iss.conflicts || []).includes(selectedDecision.id)
      )
    : [];

  const graphAnalysis = dashboard?.graphAnalysis || null;
  const selectedGraphMetrics =
    selectedDecision && graphAnalysis?.blastRadiusByDecision
      ? graphAnalysis.blastRadiusByDecision[selectedDecision.id]
      : null;

  return (
    <div className="dg-page">
      <div className="dg-container">
        {/* Clean Header */}
        <header className="dg-header">
          <div className="dg-brand">
            <div className="dg-mark">
              <IconShield size={19} />
            </div>
            <div>
              <h1 className="dg-title">DecisionGuard</h1>
              <div className="dg-subtitle">
                <span>Architecture & Business Guardrails for Jira</span>
                <span className="dg-live-chip">
                  <span className="dg-live-dot" />
                  Rovo · MCP · Auto-Sync
                </span>
              </div>
            </div>
          </div>

          <div className="dg-actions">
            <button
              className="dg-btn dg-btn-subtle dg-btn-icon"
              title="Refresh"
              onClick={loadAll}
              disabled={busy}
            >
              <IconRefresh size={15} />
            </button>
            <button
              className="dg-btn dg-btn-subtle"
              onClick={handleSyncConfluenceAndJira}
              disabled={busy}
            >
              <IconZap size={15} />
              Sync Confluence &amp; Jira
            </button>
            <button
              className="dg-btn dg-btn-subtle"
              onClick={handleSeedDemoTickets}
              disabled={busy}
            >
              <IconLayers size={15} />
              Seed Demo Tickets
            </button>
            <button
              className="dg-btn dg-btn-primary"
              onClick={() => {
                setDrawerTab('import');
                setDrawerOpen(true);
              }}
            >
              <IconPlus size={15} />
              Import Decisions
            </button>
          </div>
        </header>

        {/* Rovo Conversational Command Bar */}
        <div className="dg-rovo-bar">
          <form
            className="dg-rovo-input-row"
            onSubmit={(e) => {
              e.preventDefault();
              handleAskRovoCommand();
            }}
          >
            <span style={{ color: '#0c66e4', display: 'flex' }}>
              <IconSparkles size={16} />
            </span>
            <input
              className="dg-rovo-input"
              placeholder="Ask Rovo Architect to modify a decision, audit conflicts, or draft a new ADR..."
              value={rovoPrompt}
              onChange={(e) => setRovoPrompt(e.target.value)}
            />
            <button
              type="submit"
              className="dg-btn dg-btn-rovo dg-btn-sm"
              disabled={!rovoPrompt.trim()}
            >
              Ask Rovo
            </button>
          </form>
          <div className="dg-prompt-chips">
            <button
              type="button"
              className="dg-prompt-chip"
              onClick={() =>
                handleAskRovoCommand(
                  'Search all Active decisions using search-decisions and summarize our key Security & Architecture guardrails.'
                )
              }
            >
              Summarize active guardrails
            </button>
            <button
              type="button"
              className="dg-prompt-chip"
              onClick={() =>
                handleAskRovoCommand(
                  selectedDecision
                    ? `Let's update ${selectedDecision.id} ("${selectedDecision.title}"). First show me its current rules, then ask what I want to change and apply it with update-decision.`
                    : 'Help me update an existing decision using update-decision.'
                )
              }
            >
              {selectedDecision
                ? `Modify ${selectedDecision.id} with Rovo`
                : 'Modify a decision with Rovo'}
            </button>
            <button
              type="button"
              className="dg-prompt-chip"
              onClick={() =>
                handleAskRovoCommand(
                  'Help me draft a new Architecture Decision Record (ADR). Ask me 2 quick questions, then save it with save-decision.'
                )
              }
            >
              Draft new ADR via chat
            </button>
          </div>
        </div>

        {/* Compact Midas KPI Strip */}
        <section className="dg-kpi-grid">
          <div className="dg-kpi">
            <div>
              <div className="dg-kpi-label">Compliance Score</div>
              <div className="dg-kpi-value tabular">{complianceScore}%</div>
              <div className="dg-kpi-sub">
                {dashboard?.totalIssuesScanned ?? 0} tickets scanned
              </div>
            </div>
            <ComplianceRing score={complianceScore} />
          </div>

          <div className="dg-kpi">
            <div>
              <div className="dg-kpi-label">Active Guardrails</div>
              <div className="dg-kpi-value tabular">{activeDecisions.length}</div>
              <div className="dg-kpi-sub">{supersededCount} superseded retired</div>
            </div>
          </div>

          <div className="dg-kpi">
            <div>
              <div className="dg-kpi-label">Tickets Guarded</div>
              <div className="dg-kpi-value tabular">
                {dashboard?.guardedCount ?? 0}
                <span style={{ fontSize: 15, fontWeight: 500, color: '#626f86' }}>
                  /{dashboard?.totalIssuesScanned ?? 0}
                </span>
              </div>
              <div className="dg-kpi-sub">Served via Forge MCP</div>
            </div>
          </div>

          <div className="dg-kpi">
            <div>
              <div className="dg-kpi-label">Conflicts Blocked</div>
              <div
                className="dg-kpi-value tabular"
                style={{
                  color: (dashboard?.totalConflicts ?? 0) > 0 ? '#c9372c' : '#1f845a'
                }}
              >
                {dashboard?.totalConflicts ?? 0}
              </div>
              <div className="dg-kpi-sub">Flagged on Kanban board</div>
            </div>
          </div>
        </section>

        {/* Migration Progress / Report */}
        {migrationLoading && (
          <div className="dg-alert dg-alert-info">
            <div className="dg-alert-head">
              <span className="dg-alert-title">
                <span
                  className="dg-spinner"
                  style={{ width: 16, height: 16, borderWidth: 2 }}
                />
                Scanning Jira board and auto-migrating affected tickets...
              </span>
            </div>
          </div>
        )}

        {migrationReport && (
          <div className="dg-alert dg-alert-success">
            <div className="dg-alert-head">
              <span className="dg-alert-title">
                <IconCheck size={16} />
                Auto-Migration Complete: {migrationReport.oldDecisionId}
                {migrationReport.replacementDecisionId
                  ? ` → ${migrationReport.replacementDecisionId}`
                  : ' retired'}
              </span>
              <div className="dg-actions">
                <button
                  className="dg-btn dg-btn-subtle dg-btn-sm"
                  onClick={() => handleUndoMigration(migrationReport.migrationId)}
                  disabled={busy}
                >
                  <IconUndo size={13} />
                  Undo
                </button>
                <button
                  className="dg-btn dg-btn-ghost dg-btn-sm dg-btn-icon"
                  onClick={() => setMigrationReport(null)}
                >
                  <IconX size={14} />
                </button>
              </div>
            </div>
            <div style={{ fontSize: 12.5 }}>
              Scanned <strong>{migrationReport.totalScanned}</strong> · Migrated{' '}
              <strong>{migrationReport.totalMigrated}</strong> · New conflicts:{' '}
              <strong>{migrationReport.totalNewConflicts}</strong>.
            </div>
          </div>
        )}

        {banner && (
          <div className={`dg-alert dg-alert-${banner.type}`}>
            <div className="dg-alert-head">
              <span className="dg-alert-title">{banner.text}</span>
              <button
                className="dg-btn dg-btn-ghost dg-btn-sm dg-btn-icon"
                onClick={() => setBanner(null)}
              >
                <IconX size={14} />
              </button>
            </div>
          </div>
        )}

        {/* Underline Tabs */}
        <div className="dg-tabs-bar">
          <nav className="dg-tabs">
            <button
              className={`dg-tab ${mainTab === 'library' ? 'active' : ''}`}
              onClick={() => setMainTab('library')}
            >
              Decisions
              <span className="dg-tab-count tabular">{decisions.length}</span>
            </button>
            <button
              className={`dg-tab ${mainTab === 'map' ? 'active' : ''}`}
              onClick={() => setMainTab('map')}
            >
              <IconGitBranch size={13} />
              Dependency Map
            </button>
            <button
              className={`dg-tab ${mainTab === 'dashboard' ? 'active' : ''}`}
              onClick={() => setMainTab('dashboard')}
            >
              Board Coverage
              <span className="dg-tab-count tabular">{issueOverview.length}</span>
            </button>
            <button
              className={`dg-tab ${mainTab === 'audit' ? 'active' : ''}`}
              onClick={() => setMainTab('audit')}
            >
              Agent Activity
              <span className="dg-tab-count tabular">{auditLogs.length}</span>
            </button>
            <button
              className={`dg-tab ${mainTab === 'settings' ? 'active' : ''}`}
              onClick={() => setMainTab('settings')}
            >
              Settings
            </button>
          </nav>
        </div>

        {/* ==================== VIEW 1: LINEAR / MIDAS MASTER-DETAIL ==================== */}
        {mainTab === 'library' && (
          <>
            {loading ? (
              <div className="dg-spinner-wrap">
                <div className="dg-spinner" />
              </div>
            ) : decisions.length === 0 ? (
              <div className="dg-empty">
                <IconFile size={26} />
                <strong style={{ color: '#172b4d', fontSize: 14 }}>
                  No decision records yet
                </strong>
                <span style={{ fontSize: 12.5, maxWidth: 380 }}>
                  Import an ARCHITECTURE.md or Business Analysis file, or sync from
                  Confluence to start governing your Kanban board.
                </span>
                <button
                  className="dg-btn dg-btn-primary"
                  style={{ marginTop: 6 }}
                  onClick={() => {
                    setDrawerTab('import');
                    setDrawerOpen(true);
                  }}
                >
                  <IconUpload size={14} />
                  Import .md File
                </button>
              </div>
            ) : (
              <div className="dg-split">
                {/* LEFT MASTER LIST (Ultra-clean 1-line rows) */}
                <aside className="dg-master">
                  <div className="dg-master-head">
                    <div className="dg-search-wrap" style={{ width: '100%' }}>
                      <span className="dg-search-icon">
                        <IconSearch size={14} />
                      </span>
                      <input
                        className="dg-input dg-search-input"
                        placeholder="Filter decisions..."
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                      />
                    </div>
                    <select
                      className="dg-select"
                      value={filterCat}
                      onChange={(e) => setFilterCat(e.target.value)}
                    >
                      {CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c === 'ALL' ? 'All Categories' : c}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="dg-master-list">
                    {filtered.map((dec) => {
                      const ticketCount = issueOverview.filter(
                        (iss) =>
                          (iss.linkedIds || []).includes(dec.id) ||
                          (iss.conflicts || []).includes(dec.id)
                      ).length;
                      const conflictCount = issueOverview.filter((iss) =>
                        (iss.conflicts || []).includes(dec.id)
                      ).length;

                      return (
                        <button
                          key={dec.id}
                          className={`dg-row ${
                            selectedDecision?.id === dec.id ? 'selected' : ''
                          } ${dec.status !== 'Active' ? 'is-superseded' : ''}`}
                          onClick={() => {
                            setSelectedId(dec.id);
                            setEditing(false);
                            setMigratingId(null);
                          }}
                        >
                          <div className="dg-row-top">
                            <span className="dg-meta-row">
                              <span className="dg-id">{dec.id}</span>
                              <span className={`dg-lozenge ${lozengeClass(dec.category)}`}>
                                {dec.category}
                              </span>
                            </span>
                            <span
                              className="tabular"
                              style={{
                                fontSize: 11,
                                fontWeight: 600,
                                color: conflictCount > 0 ? '#c9372c' : '#626f86'
                              }}
                            >
                              {conflictCount > 0
                                ? `${conflictCount} conflict`
                                : ticketCount > 0
                                ? `${ticketCount} ticket${ticketCount > 1 ? 's' : ''}`
                                : dec.status === 'Active'
                                ? 'Active'
                                : 'Retired'}
                            </span>
                          </div>
                          <div className="dg-row-title">{dec.title}</div>
                        </button>
                      );
                    })}
                  </div>
                </aside>

                {/* RIGHT DETAIL & EDIT WORKSPACE */}
                <section className="dg-detail">
                  {!selectedDecision ? (
                    <div className="dg-empty">Select a decision to inspect.</div>
                  ) : editing ? (
                    <form
                      onSubmit={handleSaveEdit}
                      style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
                    >
                      <div className="dg-card-top">
                        <strong style={{ fontSize: 15 }}>
                          Edit {selectedDecision.id} (v{(selectedDecision.version || 1) + 1})
                        </strong>
                        <button
                          type="button"
                          className="dg-btn dg-btn-ghost dg-btn-sm"
                          onClick={() => setEditing(false)}
                        >
                          Cancel
                        </button>
                      </div>
                      <div className="dg-field">
                        <label>Title</label>
                        <input
                          className="dg-input"
                          value={editForm.title}
                          onChange={(e) =>
                            setEditForm({ ...editForm, title: e.target.value })
                          }
                        />
                      </div>
                      <div className="dg-field">
                        <label>Category</label>
                        <select
                          className="dg-select"
                          value={editForm.category}
                          onChange={(e) =>
                            setEditForm({ ...editForm, category: e.target.value })
                          }
                        >
                          <option value="Architecture">Architecture</option>
                          <option value="Security">Security</option>
                          <option value="Business Rule">Business Rule</option>
                          <option value="API Contract">API Contract</option>
                        </select>
                      </div>
                      <div className="dg-field">
                        <label>Summary</label>
                        <textarea
                          className="dg-textarea"
                          value={editForm.summary}
                          onChange={(e) =>
                            setEditForm({ ...editForm, summary: e.target.value })
                          }
                        />
                      </div>
                      <div className="dg-grid-2">
                        <div className="dg-field">
                          <label>Do's (one per line)</label>
                          <textarea
                            className="dg-textarea"
                            value={editForm.dos}
                            onChange={(e) =>
                              setEditForm({ ...editForm, dos: e.target.value })
                            }
                          />
                        </div>
                        <div className="dg-field">
                          <label>Don'ts (one per line)</label>
                          <textarea
                            className="dg-textarea"
                            value={editForm.donts}
                            onChange={(e) =>
                              setEditForm({ ...editForm, donts: e.target.value })
                            }
                          />
                        </div>
                      </div>
                      <div className="dg-grid-2">
                        <div className="dg-field">
                          <label>Tags (comma-separated)</label>
                          <input
                            className="dg-input"
                            value={editForm.tags}
                            onChange={(e) =>
                              setEditForm({ ...editForm, tags: e.target.value })
                            }
                          />
                        </div>
                        <div className="dg-field">
                          <label>Conflict Triggers (comma-separated)</label>
                          <input
                            className="dg-input"
                            value={editForm.forbiddenTerms}
                            onChange={(e) =>
                              setEditForm({
                                ...editForm,
                                forbiddenTerms: e.target.value
                              })
                            }
                          />
                        </div>
                      </div>
                      <div className="dg-actions">
                        <button
                          type="submit"
                          className="dg-btn dg-btn-primary"
                          disabled={busy}
                        >
                          Save v{(selectedDecision.version || 1) + 1}
                        </button>
                      </div>
                    </form>
                  ) : (
                    <>
                      <div className="dg-card-top">
                        <div className="dg-meta-row">
                          <span className="dg-id">{selectedDecision.id}</span>
                          <span
                            className={`dg-lozenge ${lozengeClass(
                              selectedDecision.category
                            )}`}
                          >
                            {selectedDecision.category}
                          </span>
                          <span
                            className={`dg-lozenge ${
                              selectedDecision.status === 'Active'
                                ? 'loz-active'
                                : 'loz-superseded'
                            }`}
                          >
                            <span className="dg-status-dot" />
                            {selectedDecision.status}
                            {selectedDecision.supersededBy
                              ? ` → ${selectedDecision.supersededBy}`
                              : ''}
                          </span>
                          <span className="dg-id">v{selectedDecision.version || 1}</span>
                          {selectedDecision.confluencePageId && (
                            <span className="dg-lozenge loz-architecture">
                              Confluence Synced (#{selectedDecision.confluencePageId})
                            </span>
                          )}
                          {selectedGraphMetrics && (
                            <span
                              className="dg-lozenge loz-api tabular"
                              title="Distance-decayed multi-hop Blast Radius Risk Score R(d)"
                            >
                              Blast Radius R(d): {selectedGraphMetrics.riskScore}
                            </span>
                          )}
                        </div>

                        <div className="dg-actions">
                          <button
                            className="dg-btn dg-btn-rovo dg-btn-sm"
                            onClick={() =>
                              handleAskRovoCommand(
                                `I want to review and modify decision ${selectedDecision.id} ("${selectedDecision.title}"). Summarize its current Do's/Don'ts and ask what changes I'd like to apply with update-decision.`
                              )
                            }
                            disabled={busy}
                          >
                            <IconSparkles size={13} />
                            Edit with Rovo
                          </button>
                          <button
                            className="dg-btn dg-btn-subtle dg-btn-sm"
                            onClick={() => startEdit(selectedDecision)}
                            disabled={busy}
                          >
                            <IconEdit size={13} />
                            Edit
                          </button>
                          {selectedDecision.status === 'Active' ? (
                            <button
                              className="dg-btn dg-btn-subtle dg-btn-sm"
                              onClick={() => {
                                setMigratingId(
                                  migratingId === selectedDecision.id
                                    ? null
                                    : selectedDecision.id
                                );
                                setReplacementId('');
                              }}
                              disabled={busy}
                            >
                              <IconArrowSwap size={13} />
                              Supersede
                            </button>
                          ) : (
                            <button
                              className="dg-btn dg-btn-subtle dg-btn-sm"
                              onClick={() => handleReactivate(selectedDecision.id)}
                              disabled={busy}
                            >
                              Reactivate
                            </button>
                          )}
                          <button
                            className="dg-btn dg-btn-danger-ghost dg-btn-sm dg-btn-icon"
                            title="Delete"
                            onClick={() => handleDelete(selectedDecision.id)}
                            disabled={busy}
                          >
                            <IconTrash size={14} />
                          </button>
                        </div>
                      </div>

                      <h2
                        style={{
                          margin: '14px 0 8px',
                          fontSize: 18,
                          fontWeight: 700,
                          letterSpacing: '-0.02em'
                        }}
                      >
                        {selectedDecision.title}
                      </h2>
                      <p className="dg-card-summary" style={{ fontSize: 13.5 }}>
                        {selectedDecision.summary}
                      </p>

                      {migratingId === selectedDecision.id && (
                        <div className="dg-migrate-inline">
                          <div style={{ fontWeight: 700, fontSize: 12.5 }}>
                            Blast Radius Auto-Migration — {selectedDecision.id}
                          </div>
                          <div style={{ fontSize: 12, color: '#44546f' }}>
                            Automatically migrates affected Jira tickets, Kanban labels,
                            and MCP Context Packs with 1-click Undo.
                          </div>
                          <div className="dg-actions">
                            <select
                              className="dg-select"
                              style={{ maxWidth: 320 }}
                              value={replacementId}
                              onChange={(e) => setReplacementId(e.target.value)}
                            >
                              <option value="">Retire without replacement</option>
                              {activeDecisions
                                .filter((other) => other.id !== selectedDecision.id)
                                .map((other) => (
                                  <option key={other.id} value={other.id}>
                                    Replace with {other.id} — {other.title}
                                  </option>
                                ))}
                            </select>
                            <button
                              className="dg-btn dg-btn-primary dg-btn-sm"
                              onClick={() => handleRunBlastRadius(selectedDecision.id)}
                              disabled={migrationLoading}
                            >
                              Run Migration
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="dg-detail-section">
                        <div className="dg-detail-label">Guardrails (Do & Don't)</div>
                        <div className="dg-rules" style={{ marginTop: 0 }}>
                          {(selectedDecision.dos || []).map((item, i) => (
                            <div key={`do-${i}`} className="dg-rule dg-rule-do">
                              <span className="dg-rule-icon">
                                <IconCheck size={13} />
                              </span>
                              <span>{item}</span>
                            </div>
                          ))}
                          {(selectedDecision.donts || []).map((item, i) => (
                            <div key={`dont-${i}`} className="dg-rule dg-rule-dont">
                              <span className="dg-rule-icon">
                                <IconX size={13} />
                              </span>
                              <span>{item}</span>
                            </div>
                          ))}
                        </div>
                      </div>

                      <div className="dg-detail-section">
                        <div className="dg-detail-label">
                          Affected Jira Tickets ({linkedIssuesForSelected.length})
                        </div>
                        {linkedIssuesForSelected.length === 0 ? (
                          <span style={{ fontSize: 12.5, color: '#626f86' }}>
                            No Jira tickets linked to this decision yet.
                          </span>
                        ) : (
                          <div className="dg-list">
                            {linkedIssuesForSelected.map((iss) => {
                              const isConf = (iss.conflicts || []).includes(
                                selectedDecision.id
                              );
                              return (
                                <div key={iss.key} className="dg-audit-row">
                                  <div className="dg-meta-row">
                                    <span className="dg-id">{iss.key}</span>
                                    <span style={{ fontSize: 13, fontWeight: 500 }}>
                                      {iss.summary}
                                    </span>
                                  </div>
                                  <span
                                    className={`dg-lozenge ${
                                      isConf ? 'loz-security' : 'loz-active'
                                    }`}
                                  >
                                    {isConf ? 'Conflict' : 'Compliant'}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      {selectedGraphMetrics?.formalConstraints?.length > 0 && (
                        <div className="dg-detail-section">
                          <div className="dg-detail-label">
                            Formal Typed Constraints (UNSAT Solver)
                          </div>
                          <div className="dg-tags" style={{ marginTop: 0 }}>
                            {selectedGraphMetrics.formalConstraints.map((fc) => (
                              <span key={fc} className="dg-id">
                                {fc}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}

                      {selectedDecision.tags?.length > 0 && (
                        <div className="dg-detail-section">
                          <div className="dg-detail-label">Matching Keywords</div>
                          <div className="dg-tags" style={{ marginTop: 0 }}>
                            {selectedDecision.tags.map((t) => (
                              <span key={t} className="dg-tag">
                                {t}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </section>
              </div>
            )}
          </>
        )}

        {/* ==================== VIEW 2: INTERACTIVE SVG DEPENDENCY MAP ==================== */}
        {mainTab === 'map' && (
          <DecisionMap
            decisions={decisions}
            issues={issueOverview}
            onSelectDecision={(id) => {
              setSelectedId(id);
              setMainTab('library');
            }}
          />
        )}

        {/* ==================== VIEW 3: BOARD COVERAGE TABLE ==================== */}
        {mainTab === 'dashboard' && (
          <div className="dg-surface">
            <h3 className="dg-section-title">
              Kanban Ticket Compliance ({issueOverview.length})
            </h3>
            {issueOverview.length === 0 ? (
              <div className="dg-empty">
                <span>
                  No Jira tickets found yet. Click "Seed Demo Tickets" above to test.
                </span>
              </div>
            ) : (
              <table className="dg-table">
                <thead>
                  <tr>
                    <th>Ticket</th>
                    <th>Summary</th>
                    <th>Linked Decisions</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {issueOverview.map((iss) => (
                    <tr key={iss.key}>
                      <td>
                        <span className="dg-id">{iss.key}</span>
                      </td>
                      <td style={{ fontWeight: 500 }}>{iss.summary}</td>
                      <td>
                        {iss.linkedIds.length > 0 ? (
                          <div className="dg-meta-row">
                            {iss.linkedIds.map((id) => (
                              <span key={id} className="dg-lozenge loz-architecture">
                                {id}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span style={{ color: '#626f86', fontSize: 12 }}>Unlinked</span>
                        )}
                      </td>
                      <td>
                        {iss.conflictCount > 0 ? (
                          <span className="dg-lozenge loz-security">
                            <IconAlert size={12} />
                            {iss.conflictCount} Conflict ({iss.conflicts.join(', ')})
                          </span>
                        ) : (
                          <span className="dg-lozenge loz-active">
                            <IconCheck size={12} />
                            Compliant
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* ==================== VIEW 4: AGENT ACTIVITY ==================== */}
        {mainTab === 'audit' && (
          <div className="dg-surface">
            <div className="dg-card-top" style={{ marginBottom: 14 }}>
              <div>
                <h3 className="dg-section-title" style={{ marginBottom: 2 }}>
                  MCP & Rovo Agent Audit Log
                </h3>
                <span style={{ fontSize: 12.5, color: '#626f86' }}>
                  Real-time telemetry of Forge MCP pulls, Rovo audits, and Auto-Trigger
                  events.
                </span>
              </div>
              <button className="dg-btn dg-btn-subtle dg-btn-sm" onClick={loadAll}>
                <IconRefresh size={13} />
                Refresh
              </button>
            </div>

            {auditLogs.length === 0 ? (
              <div className="dg-empty">
                <IconTerminal size={22} />
                <span>No agent events recorded yet.</span>
              </div>
            ) : (
              <div className="dg-list">
                {auditLogs.map((evt) => (
                  <div key={evt.id} className="dg-audit-row">
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                      <div className="dg-meta-row">
                        <span className="dg-id">{evt.source}</span>
                        <span className="dg-lozenge loz-architecture">{evt.tool}</span>
                        {evt.issueKey && (
                          <span className="dg-lozenge loz-business">{evt.issueKey}</span>
                        )}
                        <span
                          className={`dg-lozenge ${
                            evt.status === 'BLOCKED'
                              ? 'loz-security'
                              : evt.status === 'MIGRATED'
                              ? 'loz-api'
                              : 'loz-active'
                          }`}
                        >
                          {evt.status}
                        </span>
                      </div>
                      <span style={{ fontSize: 13 }}>{evt.summary}</span>
                    </div>
                    <span
                      className="tabular"
                      style={{ fontSize: 11.5, color: '#626f86', whiteSpace: 'nowrap' }}
                    >
                      {new Date(evt.timestamp).toLocaleTimeString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
        {/* ==================== VIEW 5: AUTOMATION SETTINGS ==================== */}
        {mainTab === 'settings' && (
          <div className="dg-surface">
            <h3 className="dg-section-title" style={{ marginBottom: 4 }}>
              Automation &amp; MCP Configuration
            </h3>
            <p className="dg-card-summary" style={{ marginBottom: 14 }}>
              Configure how DecisionGuard automatically enforces specs across Jira,
              Confluence, Rovo AI, and your Forge MCP Server.
            </p>

            <div className="dg-setting-row">
              <div>
                <strong style={{ fontSize: 13.5 }}>Jira Spec Comments</strong>
                <div style={{ fontSize: 12.5, color: '#626f86' }}>
                  Automatically write structured governing specs and Confluence links as a
                  single self-updating comment on Jira tickets.
                </div>
              </div>
              <div className="dg-segmented">
                {[
                  { id: 'all', label: 'All Matched' },
                  { id: 'conflicts_only', label: 'Conflicts Only' },
                  { id: 'off', label: 'Off' }
                ].map((opt) => (
                  <button
                    key={opt.id}
                    className={`dg-seg-btn ${settings.commentMode === opt.id ? 'active' : ''}`}
                    onClick={() => handleSaveSetting({ commentMode: opt.id })}
                    disabled={busy}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="dg-setting-row">
              <div>
                <strong style={{ fontSize: 13.5 }}>Auto-Label Kanban Cards</strong>
                <div style={{ fontSize: 12.5, color: '#626f86' }}>
                  Stamp <code>decision-conflict</code> or <code>decision-guarded</code> on
                  Jira tickets automatically.
                </div>
              </div>
              <button
                className={`dg-switch ${settings.autoLabelJira ? 'on' : ''}`}
                onClick={() =>
                  handleSaveSetting({ autoLabelJira: !settings.autoLabelJira })
                }
                disabled={busy}
              >
                <span className="dg-switch-knob" />
              </button>
            </div>

            <div className="dg-setting-row">
              <div>
                <strong style={{ fontSize: 13.5 }}>Include Decision ID Labels</strong>
                <div style={{ fontSize: 12.5, color: '#626f86' }}>
                  Also tag Jira cards with specific rule IDs (e.g. <code>sec-001</code>,{' '}
                  <code>adr-003</code>) for instant board filtering.
                </div>
              </div>
              <button
                className={`dg-switch ${settings.includeDecisionIdLabels ? 'on' : ''}`}
                onClick={() =>
                  handleSaveSetting({
                    includeDecisionIdLabels: !settings.includeDecisionIdLabels
                  })
                }
                disabled={busy}
              >
                <span className="dg-switch-knob" />
              </button>
            </div>

            <div className="dg-setting-row">
              <div>
                <strong style={{ fontSize: 13.5 }}>
                  Bi-Directional Confluence Sync &amp; Remote Links
                </strong>
                <div style={{ fontSize: 12.5, color: '#626f86' }}>
                  Automatically publish decisions as labeled Confluence pages and attach
                  native Confluence links to Jira tickets.
                </div>
              </div>
              <button
                className={`dg-switch ${settings.autoPublishConfluence ? 'on' : ''}`}
                onClick={() =>
                  handleSaveSetting({
                    autoPublishConfluence: !settings.autoPublishConfluence,
                    autoLinkConfluence: !settings.autoPublishConfluence
                  })
                }
                disabled={busy}
              >
                <span className="dg-switch-knob" />
              </button>
            </div>

            <div className="dg-setting-row">
              <div>
                <strong style={{ fontSize: 13.5 }}>
                  MCP 0/1 Knapsack Token Budget
                </strong>
                <div style={{ fontSize: 12.5, color: '#626f86' }}>
                  Maximum token budget used by the BM25 + 0/1 Knapsack DP compiler when
                  serving Context Packs to AI coding agents via <code>rovo:mcp</code>.
                </div>
              </div>
              <div className="dg-segmented">
                {[600, 900, 1500].map((val) => (
                  <button
                    key={val}
                    className={`dg-seg-btn tabular ${
                      Number(settings.mcpTokenBudget) === val ? 'active' : ''
                    }`}
                    onClick={() => handleSaveSetting({ mcpTokenBudget: val })}
                    disabled={busy}
                  >
                    {val} tok
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* ==================== LIVE ARCHITECT CHAT DRAWER ==================== */}
      {chatOpen && (
        <div
          className="dg-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setChatOpen(false);
          }}
        >
          <aside className="dg-drawer">
            <div className="dg-drawer-head">
              <div className="dg-meta-row">
                <IconSparkles size={16} />
                <strong style={{ fontSize: 15 }}>DecisionGuard Architect Chat</strong>
              </div>
              <div className="dg-actions">
                {rovoAvailable && (
                  <button
                    className="dg-btn dg-btn-subtle dg-btn-sm"
                    onClick={handleOpenExternalRovo}
                  >
                    Open in Rovo
                  </button>
                )}
                <button
                  className="dg-btn dg-btn-ghost dg-btn-sm dg-btn-icon"
                  onClick={() => setChatOpen(false)}
                >
                  <IconX size={16} />
                </button>
              </div>
            </div>

            <div className="dg-chat-messages">
              {chatMessages.map((m, idx) => (
                <div
                  key={idx}
                  className={`dg-msg ${
                    m.role === 'user' ? 'dg-msg-user' : 'dg-msg-assistant'
                  }`}
                >
                  <div>{m.text}</div>
                  {m.actionsTaken && m.actionsTaken.length > 0 && (
                    <div className="dg-meta-row" style={{ marginTop: 8 }}>
                      {m.actionsTaken.map((a, i) => (
                        <span key={i} className="dg-lozenge loz-active">
                          <IconCheck size={11} />
                          {a}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
              {chatBusy && (
                <div className="dg-msg dg-msg-assistant">
                  <span style={{ color: '#626f86' }}>Thinking...</span>
                </div>
              )}
            </div>

            <form
              className="dg-chat-footer"
              onSubmit={(e) => {
                e.preventDefault();
                handleAskRovoCommand(chatInput);
              }}
            >
              <input
                className="dg-input"
                placeholder="Ask about a ticket (KAN-2), audit conflicts, or update SEC-001: ..."
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                disabled={chatBusy}
              />
              <button
                type="submit"
                className="dg-btn dg-btn-primary"
                disabled={chatBusy || !chatInput.trim()}
              >
                Send
              </button>
            </form>
          </aside>
        </div>
      )}

      {/* ==================== SLIDE-OVER IMPORT DRAWER ==================== */}
      {drawerOpen && (
        <div
          className="dg-backdrop"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDrawerOpen(false);
          }}
        >
          <aside className="dg-drawer">
            <div className="dg-drawer-head">
              <strong style={{ fontSize: 15 }}>Import Decisions</strong>
              <button
                className="dg-btn dg-btn-ghost dg-btn-sm dg-btn-icon"
                onClick={() => setDrawerOpen(false)}
              >
                <IconX size={16} />
              </button>
            </div>

            <div className="dg-drawer-body">
              <div className="dg-segmented" style={{ width: '100%' }}>
                <button
                  style={{ flex: 1 }}
                  className={`dg-seg-btn ${drawerTab === 'import' ? 'active' : ''}`}
                  onClick={() => setDrawerTab('import')}
                >
                  Markdown (.md)
                </button>
                <button
                  style={{ flex: 1 }}
                  className={`dg-seg-btn ${drawerTab === 'confluence' ? 'active' : ''}`}
                  onClick={() => {
                    setDrawerTab('confluence');
                    if (!confState.loaded) loadConfluence();
                  }}
                >
                  Confluence
                </button>
                <button
                  style={{ flex: 1 }}
                  className={`dg-seg-btn ${drawerTab === 'manual' ? 'active' : ''}`}
                  onClick={() => setDrawerTab('manual')}
                >
                  Manual
                </button>
              </div>

              {drawerTab === 'import' && (
                <>
                  <div
                    className={`dg-dropzone ${dragging ? 'dragging' : ''}`}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragging(true);
                    }}
                    onDragLeave={() => setDragging(false)}
                    onDrop={handleDrop}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".md,.markdown,.txt"
                      multiple
                      style={{ display: 'none' }}
                      onChange={(e) => readSelectedFiles(e.target.files)}
                    />
                    <div className="dg-dropzone-icon">
                      <IconUpload size={18} />
                    </div>
                    <strong style={{ fontSize: 13.5, color: '#172b4d' }}>
                      Drop ARCHITECTURE.md or Business Analysis file
                    </strong>
                    <span style={{ fontSize: 12, color: '#626f86' }}>
                      Click to browse (.md, .txt) — supports structured or raw notes
                    </span>
                  </div>

                  {files.length > 0 && (
                    <div className="dg-meta-row">
                      {files.map((f, idx) => (
                        <span key={`${f.name}-${idx}`} className="dg-file-chip">
                          <IconCheck size={12} />
                          {f.name}
                          <span
                            style={{ cursor: 'pointer', display: 'flex' }}
                            onClick={() =>
                              setFiles((prev) => prev.filter((_, i) => i !== idx))
                            }
                          >
                            <IconX size={12} />
                          </span>
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="dg-field">
                    <label>Or paste Markdown / raw notes</label>
                    <textarea
                      className="dg-textarea"
                      placeholder="Paste any Markdown spec or meeting notes..."
                      value={pastedMd}
                      onChange={(e) => setPastedMd(e.target.value)}
                    />
                  </div>

                  <div className="dg-field">
                    <label>Category Detection</label>
                    <select
                      className="dg-select"
                      value={importCat}
                      onChange={(e) => setImportCat(e.target.value)}
                    >
                      <option value="AUTO">Auto-detect per decision</option>
                      <option value="Architecture">Architecture</option>
                      <option value="Security">Security</option>
                      <option value="Business Rule">Business Rule</option>
                      <option value="API Contract">API Contract</option>
                    </select>
                  </div>

                  <div className="dg-actions" style={{ marginTop: 4 }}>
                    <button
                      className="dg-btn dg-btn-primary"
                      style={{ flex: 1 }}
                      onClick={handleInstantParse}
                      disabled={busy}
                    >
                      <IconZap size={14} />
                      Instant Parse
                    </button>
                    <button
                      className="dg-btn dg-btn-rovo"
                      style={{ flex: 1 }}
                      onClick={handleParseWithRovo}
                      disabled={busy}
                    >
                      <IconSparkles size={14} />
                      Parse with Rovo AI
                    </button>
                  </div>
                </>
              )}

              {drawerTab === 'confluence' && (
                <>
                  {!confState.loaded ? (
                    <div className="dg-spinner-wrap">
                      <div className="dg-spinner" />
                    </div>
                  ) : !confState.available ? (
                    <div className="dg-empty">
                      <span>{confState.message}</span>
                      <button
                        className="dg-btn dg-btn-subtle dg-btn-sm"
                        onClick={loadConfluence}
                      >
                        Retry Connection
                      </button>
                    </div>
                  ) : confState.pages.length === 0 ? (
                    <div className="dg-empty">
                      <span>No Confluence pages found on this site yet.</span>
                    </div>
                  ) : (
                    <div className="dg-list">
                      {confState.pages.map((p) => (
                        <div key={p.id} className="dg-audit-row">
                          <div>
                            <strong style={{ fontSize: 13 }}>{p.title}</strong>
                            <div style={{ fontSize: 11.5, color: '#626f86' }}>
                              Page ID: {p.id}
                            </div>
                          </div>
                          <button
                            className="dg-btn dg-btn-primary dg-btn-sm"
                            onClick={() => handleImportConfluencePage(p.id)}
                            disabled={busy}
                          >
                            Import
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}

              {drawerTab === 'manual' && (
                <form
                  onSubmit={handleManualCreate}
                  style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
                >
                  <div className="dg-field">
                    <label>Title *</label>
                    <input
                      className="dg-input"
                      placeholder="e.g. Use HttpOnly Cookies for Auth Tokens"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                    />
                  </div>
                  <div className="dg-field">
                    <label>Category</label>
                    <select
                      className="dg-select"
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                    >
                      <option value="Architecture">Architecture</option>
                      <option value="Security">Security</option>
                      <option value="Business Rule">Business Rule</option>
                      <option value="API Contract">API Contract</option>
                    </select>
                  </div>
                  <div className="dg-field">
                    <label>Summary *</label>
                    <textarea
                      className="dg-textarea"
                      placeholder="Explain the decision and rationale..."
                      value={summary}
                      onChange={(e) => setSummary(e.target.value)}
                    />
                  </div>
                  <div className="dg-field">
                    <label>Do's (one per line)</label>
                    <textarea
                      className="dg-textarea"
                      value={dos}
                      onChange={(e) => setDos(e.target.value)}
                    />
                  </div>
                  <div className="dg-field">
                    <label>Don'ts (one per line)</label>
                    <textarea
                      className="dg-textarea"
                      value={donts}
                      onChange={(e) => setDonts(e.target.value)}
                    />
                  </div>
                  <div className="dg-field">
                    <label>Matching Tags (comma-separated)</label>
                    <input
                      className="dg-input"
                      placeholder="auth, jwt, session"
                      value={tags}
                      onChange={(e) => setTags(e.target.value)}
                    />
                  </div>
                  <div className="dg-field">
                    <label>Conflict Trigger Terms (comma-separated)</label>
                    <input
                      className="dg-input"
                      placeholder="localstorage, sessionstorage"
                      value={forbiddenTerms}
                      onChange={(e) => setForbiddenTerms(e.target.value)}
                    />
                  </div>
                  <button type="submit" className="dg-btn dg-btn-primary" disabled={busy}>
                    Save Decision
                  </button>
                </form>
              )}
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
