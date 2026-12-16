import React, { useEffect, useState } from 'react';
import { invoke, router, rovo, view } from '@forge/bridge';
import { formatExecutiveGovernanceReport } from '../../../src/shared/governanceReport';
import type {
  CreateRemediationResponse,
  HubOverviewResponse,
  MigrateSupersedeResponse,
} from '../../../src/shared/types';
import { DependencyMap } from './components/DependencyMap';

async function invokeHub<T>(
  functionKey: string,
  payload?: Record<string, unknown>
): Promise<T> {
  const res = (await invoke(functionKey, payload)) as
    | T
    | { payload?: T; body?: T };
  if (res && typeof res === 'object' && 'payload' in res && res.payload !== undefined) {
    return res.payload;
  }
  return res as T;
}

type HubTab = 'map' | 'governance' | 'audit';
type HealthFilter =
  | 'ALL'
  | 'CONFLICT'
  | 'SHIPPED_DRIFT'
  | 'EXPIRED_WAIVER'
  | 'DRIFT'
  | 'UNCOVERED_RISK';

function formatDocType(docType: string): string {
  switch (docType) {
    case 'BA_SPEC':
      return 'BA Spec';
    case 'ARCHITECTURE':
      return 'Architecture';
    case 'SECURITY':
      return 'Security';
    case 'ADR':
      return 'ADR';
    default:
      return docType;
  }
}

function ComplianceRing({ score }: { score: number }) {
  const radius = 20;
  const circ = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, score));
  const offset = circ - (clamped / 100) * circ;
  const stroke = clamped >= 80 ? '#1F845A' : clamped >= 50 ? '#E2B203' : '#C9372C';

  return (
    <div className="sg-ring-wrap">
      <div style={{ position: 'relative', width: 52, height: 52 }}>
        <svg viewBox="0 0 52 52" width={52} height={52}>
          <circle
            cx={26}
            cy={26}
            r={radius}
            fill="none"
            stroke="var(--ds-border, #091E4224)"
            strokeWidth={5}
          />
          <circle
            cx={26}
            cy={26}
            r={radius}
            fill="none"
            stroke={stroke}
            strokeWidth={5}
            strokeLinecap="round"
            strokeDasharray={circ}
            strokeDashoffset={offset}
            transform="rotate(-90 26 26)"
          />
        </svg>
        <span
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 11.5,
            fontWeight: 700,
          }}
        >
          {score}%
        </span>
      </div>
      <span className="sg-ring-caption">Compliance</span>
    </div>
  );
}

export default function App() {
  const [tab, setTab] = useState<HubTab>('map');
  const [projectFilter, setProjectFilter] = useState<string>('');
  const [lockedProject, setLockedProject] = useState<string | null>(null);
  const [docTypeFilter, setDocTypeFilter] = useState<string>('ALL');
  const [healthFilter, setHealthFilter] = useState<HealthFilter>('ALL');
  const [selectedPageId, setSelectedPageId] = useState<string | null>(null);

  const [data, setData] = useState<HubOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rovoAvailable, setRovoAvailable] = useState(false);
  const [rovoPrompt, setRovoPrompt] = useState('');
  const [showReport, setShowReport] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const loadOverview = async (proj?: string): Promise<void> => {
    setLoading(true);
    setError(null);
    try {
      const res = await invokeHub<HubOverviewResponse>('getHubOverview', {
        projectKey: proj || undefined,
      });
      setData(res);
      if (res.specs.length > 0 && !selectedPageId) {
        setSelectedPageId(res.specs[0].pageId);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to load Architect Hub data.'
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    rovo
      .isEnabled()
      .then(setRovoAvailable)
      .catch(() => setRovoAvailable(false));

    view
      .getContext()
      .then((ctx) => {
        const ext = ctx?.extension as { project?: { key?: string } } | undefined;
        const projKey = ext?.project?.key?.toUpperCase() ?? null;
        if (projKey) {
          setLockedProject(projKey);
          setProjectFilter(projKey);
          void loadOverview(projKey);
        } else {
          void loadOverview('');
        }
      })
      .catch(() => {
        void loadOverview('');
      });
  }, []);

  const handleProjectChange = (nextProject: string): void => {
    setProjectFilter(nextProject);
    setSelectedPageId(null);
    void loadOverview(nextProject);
  };

  const handleOpenTicket = (issueKey: string): void => {
    void router.open(`/browse/${issueKey}`);
  };

  const handleOpenExternal = (url: string): void => {
    if (url) {
      void router.open(url);
    }
  };

  const handleResyncTicket = async (issueKey: string): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      const res = await invokeHub<HubOverviewResponse>('resyncTicket', {
        issueKey,
        projectKey: projectFilter || undefined,
      });
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to re-scan ${issueKey}.`);
    } finally {
      setBusy(false);
    }
  };

  const handleResyncSpecTickets = async (pageId: string): Promise<void> => {
    setBusy(true);
    setError(null);
    try {
      const res = await invokeHub<HubOverviewResponse>('resyncSpecTickets', {
        pageId,
        projectKey: projectFilter || undefined,
      });
      setData(res);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to re-sync affected tickets.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleRovoAsk = async (promptOverride?: string): Promise<void> => {
    const prompt =
      promptOverride?.trim() ||
      rovoPrompt.trim() ||
      `Review active ADR conflicts and spec compliance across ${
        projectFilter || 'our Jira projects'
      }.`;
    try {
      await rovo.open({
        type: 'forge',
        agentKey: 'specguard-rovo-agent',
        agentName: 'SpecGuard Architect',
        prompt,
      });
      if (!promptOverride) {
        setRovoPrompt('');
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to launch Rovo Chat.'
      );
    }
  };

  const handleResyncAll = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await invokeHub<HubOverviewResponse>('resyncAllTickets', {
        projectKey: projectFilter || undefined,
      });
      setData(res);
      setNotice(`Re-scanned ${res.totals.tickets} tracked ticket(s).`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to re-scan tracked tickets.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDismissOutdatedAcrossProject = async (): Promise<void> => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await invokeHub<HubOverviewResponse>(
        'dismissOutdatedAcrossProject',
        { projectKey: projectFilter || undefined }
      );
      setData(res);
      setNotice('Dismissed outdated specs across affected tickets.');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to dismiss outdated specs.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleCreateRemediation = async (
    issueKey: string,
    pageId: string
  ): Promise<void> => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const created = await invokeHub<CreateRemediationResponse>(
        'createDriftRemediation',
        {
          issueKey,
          projectKey: projectFilter || undefined,
          pageId,
        }
      );
      setNotice(`Created remediation ticket ${created.createdKey}: ${created.summary}`);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : `Failed to create remediation ticket for ${issueKey}.`
      );
    } finally {
      setBusy(false);
    }
  };

  const handleMigrateSuperseded = async (oldPageId: string): Promise<void> => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await invokeHub<{
        migration: MigrateSupersedeResponse;
        overview: HubOverviewResponse;
      }>('migrateSupersededSpec', {
        oldPageId,
        projectKey: projectFilter || undefined,
      });
      setData(res.overview);
      setSelectedPageId(res.migration.newPageId);
      setNotice(
        `Migrated ${res.migration.migratedTicketKeys.length} active ticket(s) to "${res.migration.newPageTitle}"${
          res.migration.skippedTicketKeys.length > 0
            ? ` (skipped ${res.migration.skippedTicketKeys.length} Done ticket(s))`
            : ''
        }.`
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Supersede migration failed.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleCopyReport = async (): Promise<void> => {
    if (!data) return;
    const md = formatExecutiveGovernanceReport(data);
    setShowReport((prev) => !prev);
    try {
      await navigator.clipboard.writeText(md);
      setNotice('Executive Governance Report copied to clipboard.');
    } catch {
      setNotice('Executive Governance Report generated below.');
    }
  };

  const expiredWaiverPageIds = new Set(
    (data?.expiredWaiverQueue ?? []).map((ew) => ew.pageId)
  );

  const filteredSpecs = (data?.specs ?? []).filter((s) => {
    if (docTypeFilter !== 'ALL' && s.docType !== docTypeFilter) return false;
    if (healthFilter === 'CONFLICT' && s.conflictTicketKeys.length === 0) return false;
    if (healthFilter === 'SHIPPED_DRIFT' && s.shippedDriftTicketKeys.length === 0) {
      return false;
    }
    if (healthFilter === 'EXPIRED_WAIVER' && !expiredWaiverPageIds.has(s.pageId)) {
      return false;
    }
    if (healthFilter === 'DRIFT' && !s.hasDrift) return false;
    return true;
  });

  const filteredTickets = (data?.tickets ?? []).filter((t) => {
    if (healthFilter === 'CONFLICT' && t.activeConflictCount === 0) return false;
    if (healthFilter === 'SHIPPED_DRIFT' && !t.hasShippedDrift) return false;
    if (healthFilter === 'EXPIRED_WAIVER' && t.expiredWaiverCount === 0) return false;
    if (healthFilter === 'DRIFT' && t.driftCount === 0) return false;
    if (healthFilter === 'UNCOVERED_RISK') return false;
    return true;
  });

  const selectedSpec =
    filteredSpecs.find((s) => s.pageId === selectedPageId) ?? filteredSpecs[0] ?? null;

  const activeFilterParts: string[] = [];
  if (docTypeFilter !== 'ALL') {
    activeFilterParts.push(formatDocType(docTypeFilter));
  }
  if (healthFilter === 'CONFLICT') {
    activeFilterParts.push('Conflicts Only');
  } else if (healthFilter === 'SHIPPED_DRIFT') {
    activeFilterParts.push('Shipped Drift Only');
  } else if (healthFilter === 'EXPIRED_WAIVER') {
    activeFilterParts.push('Expired Waivers Only');
  } else if (healthFilter === 'DRIFT') {
    activeFilterParts.push('Spec Drift Only');
  } else if (healthFilter === 'UNCOVERED_RISK') {
    activeFilterParts.push('Uncovered High-Risk');
  }
  const activeFilterLabel =
    activeFilterParts.length > 0 ? activeFilterParts.join(' · ') : null;

  const resetFilters = (): void => {
    setDocTypeFilter('ALL');
    setHealthFilter('ALL');
  };

  return (
    <div className="sg-page">
      <header className="sg-header">
        <div className="sg-title-group">
          <ComplianceRing score={data?.complianceScore ?? 100} />
          <div>
            <h2 className="sg-title" style={{ fontSize: 17 }}>
              {lockedProject
                ? `${lockedProject} Architecture Governance`
                : 'Architecture Governance Overview'}
            </h2>
            <p className="sg-subtitle">
              Live Confluence Spec ↔ Jira Ticket dependency graph, blast radius,
              auditable waivers, and coding-agent verification.
            </p>
          </div>
        </div>

        <div className="sg-controls">
          {!lockedProject && (
            <select
              className="sg-select"
              value={projectFilter}
              onChange={(e) => handleProjectChange(e.target.value)}
            >
              <option value="">All Projects</option>
              {(data?.projects ?? []).map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          )}

          {rovoAvailable && (
            <>
              <input
                className="sg-input"
                type="text"
                placeholder="Ask SpecGuard Architect in Rovo..."
                value={rovoPrompt}
                onChange={(e) => setRovoPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleRovoAsk();
                }}
              />
              <button
                className="sg-btn sg-btn-primary"
                type="button"
                onClick={() => void handleRovoAsk()}
              >
                Ask Rovo
              </button>
            </>
          )}

          <button
            className="sg-btn"
            type="button"
            disabled={loading || busy}
            onClick={() => void handleResyncAll()}
          >
            {busy ? 'Syncing...' : 'Re-scan All'}
          </button>

          <button
            className="sg-btn"
            type="button"
            disabled={loading || busy}
            onClick={() => void loadOverview(projectFilter)}
          >
            {loading ? 'Refreshing...' : 'Refresh'}
          </button>
        </div>
      </header>

      {error && <div className="sg-banner sg-banner-error">{error}</div>}
      {notice && <div className="sg-banner sg-banner-info">{notice}</div>}

      <section className="sg-kpi-grid">
        <div className="sg-kpi-card">
          <div className="sg-kpi-label">Governed Specs</div>
          <div className="sg-kpi-value">{data?.totals.specs ?? 0}</div>
        </div>
        <div className="sg-kpi-card">
          <div className="sg-kpi-label">Tracked Tickets</div>
          <div className="sg-kpi-value">{data?.totals.tickets ?? 0}</div>
        </div>
        <div className="sg-kpi-card">
          <div className="sg-kpi-label">Active Conflicts</div>
          <div
            className={`sg-kpi-value ${
              (data?.totals.conflicts ?? 0) > 0 ? 'sg-kpi-danger' : 'sg-kpi-success'
            }`}
          >
            {data?.totals.conflicts ?? 0}
          </div>
        </div>
        <div className="sg-kpi-card">
          <div className="sg-kpi-label">Spec Drift</div>
          <div
            className={`sg-kpi-value ${
              (data?.totals.driftSpecs ?? 0) > 0 ? 'sg-kpi-warning' : ''
            }`}
          >
            {data?.totals.driftSpecs ?? 0}
          </div>
        </div>
        <div className="sg-kpi-card">
          <div className="sg-kpi-label">Shipped Drift</div>
          <div
            className={`sg-kpi-value ${
              (data?.totals.shippedDriftTickets ?? 0) > 0 ? 'sg-kpi-danger' : ''
            }`}
          >
            {data?.totals.shippedDriftTickets ?? 0}
          </div>
        </div>
        <div className="sg-kpi-card">
          <div className="sg-kpi-label">Audited Waivers</div>
          <div className="sg-kpi-value">{data?.totals.waivers ?? 0}</div>
        </div>
        <div className="sg-kpi-card">
          <div className="sg-kpi-label">Expired Waivers</div>
          <div
            className={`sg-kpi-value ${
              (data?.totals.expiredWaivers ?? 0) > 0 ? 'sg-kpi-danger' : ''
            }`}
          >
            {data?.totals.expiredWaivers ?? 0}
          </div>
        </div>
        <div className="sg-kpi-card">
          <div className="sg-kpi-label">Uncovered Risk</div>
          <div
            className={`sg-kpi-value ${
              (data?.totals.uncoveredHighRiskTickets ?? 0) > 0 ? 'sg-kpi-warning' : ''
            }`}
          >
            {data?.totals.uncoveredHighRiskTickets ?? 0}
          </div>
        </div>
        <div className="sg-kpi-card">
          <div className="sg-kpi-label">Agent Verified</div>
          <div className="sg-kpi-value sg-kpi-success">
            {data?.totals.verifiedTickets ?? 0}
          </div>
        </div>
      </section>

      <nav className="sg-tabs">
        <button
          type="button"
          className={`sg-tab ${tab === 'map' ? 'active' : ''}`}
          onClick={() => {
            if (healthFilter === 'UNCOVERED_RISK') {
              setHealthFilter('ALL');
            }
            setTab('map');
          }}
        >
          Dependency Map
          <span className="sg-tab-badge">{data?.totals.specs ?? 0}</span>
        </button>
        <button
          type="button"
          className={`sg-tab ${tab === 'governance' ? 'active' : ''}`}
          onClick={() => setTab('governance')}
        >
          Ticket Governance
          <span className="sg-tab-badge">{data?.totals.tickets ?? 0}</span>
        </button>
        <button
          type="button"
          className={`sg-tab ${tab === 'audit' ? 'active' : ''}`}
          onClick={() => setTab('audit')}
        >
          Audit &amp; Waivers
          <span className="sg-tab-badge">
            {(data?.waivers.length ?? 0) + (data?.complianceReports.length ?? 0)}
          </span>
        </button>
      </nav>

      {tab === 'map' && (
        <section className="sg-surface">
          <div className="sg-filter-bar">
            <div className="sg-chip-row">
              {['ALL', 'ADR', 'BA_SPEC', 'ARCHITECTURE', 'SECURITY'].map((dt) => (
                <button
                  key={dt}
                  type="button"
                  className={`sg-chip ${docTypeFilter === dt ? 'active' : ''}`}
                  onClick={() => setDocTypeFilter(dt)}
                >
                  {dt === 'ALL' ? 'All Types' : formatDocType(dt)}
                </button>
              ))}
            </div>
            <div className="sg-chip-row">
              {(
                [
                  'ALL',
                  'CONFLICT',
                  'SHIPPED_DRIFT',
                  'EXPIRED_WAIVER',
                  'DRIFT',
                ] as HealthFilter[]
              ).map((hf) => (
                <button
                  key={hf}
                  type="button"
                  className={`sg-chip ${healthFilter === hf ? 'active' : ''}`}
                  onClick={() => setHealthFilter(hf)}
                >
                  {hf === 'ALL'
                    ? 'All Health'
                    : hf === 'CONFLICT'
                      ? 'Conflicts Only'
                      : hf === 'SHIPPED_DRIFT'
                        ? 'Shipped Drift Only'
                        : hf === 'EXPIRED_WAIVER'
                          ? 'Expired Waivers'
                          : 'Spec Drift Only'}
                </button>
              ))}
            </div>
          </div>

          {activeFilterLabel && (
            <div className="sg-active-filter-bar">
              <span>
                Showing <strong>{filteredSpecs.length}</strong> spec(s) &amp;{' '}
                <strong>{filteredTickets.length}</strong> ticket(s) for filter:{' '}
                <strong>{activeFilterLabel}</strong>
              </span>
              <button type="button" className="sg-btn" onClick={resetFilters}>
                Reset Filters
              </button>
            </div>
          )}

          <div className="sg-map-layout">
            <DependencyMap
              specs={filteredSpecs}
              tickets={filteredTickets}
              selectedPageId={selectedSpec?.pageId ?? null}
              hasUnfilteredData={(data?.totals.tickets ?? 0) > 0}
              activeFilterLabel={activeFilterLabel}
              onResetFilters={resetFilters}
              onSelectSpec={(pageId) => setSelectedPageId(pageId)}
              onOpenTicket={handleOpenTicket}
            />

            <aside className="sg-blast-panel">
              {selectedSpec ? (
                <>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <span className="sg-lozenge sg-loz-info">
                      {formatDocType(selectedSpec.docType)}
                    </span>
                    {selectedSpec.lifecycleStatus !== 'ACTIVE' && (
                      <span className="sg-lozenge sg-loz-danger">
                        {selectedSpec.lifecycleStatus}
                      </span>
                    )}
                    {selectedSpec.hasDrift && (
                      <span className="sg-lozenge sg-loz-warning">
                        Drift v{selectedSpec.pageVersion} → v
                        {selectedSpec.latestPageVersion}
                      </span>
                    )}
                    <span className="sg-lozenge sg-loz-default">
                      Blast Radius: {selectedSpec.blastRadiusScore}
                    </span>
                  </div>

                  <div>
                    <button
                      type="button"
                      className="sg-link"
                      onClick={() => handleOpenExternal(selectedSpec.url)}
                    >
                      {selectedSpec.title}
                    </button>
                    <div className="sg-subtitle">
                      Space {selectedSpec.spaceKey} · Page ID {selectedSpec.pageId}
                    </div>
                  </div>

                  <div>
                    <strong style={{ fontSize: 12 }}>
                      Affected Tickets ({selectedSpec.affectedTicketKeys.length})
                    </strong>
                    <div
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        gap: 6,
                        marginTop: 6,
                      }}
                    >
                      {selectedSpec.affectedTicketKeys.map((k) => {
                        const isConf = selectedSpec.conflictTicketKeys.includes(k);
                        const isShippedDrift =
                          selectedSpec.shippedDriftTicketKeys.includes(k);
                        return (
                          <button
                            key={k}
                            type="button"
                            className={`sg-lozenge ${
                              isConf || isShippedDrift ? 'sg-loz-danger' : 'sg-loz-info'
                            }`}
                            style={{ border: 'none', cursor: 'pointer' }}
                            title={
                              isShippedDrift
                                ? 'Already implemented ticket impacted by spec change'
                                : undefined
                            }
                            onClick={() => handleOpenTicket(k)}
                          >
                            {isShippedDrift ? `${k} · Shipped Drift` : k}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {selectedSpec.latestDriftDiff &&
                    (selectedSpec.latestDriftDiff.addedMust.length > 0 ||
                      selectedSpec.latestDriftDiff.addedMustNot.length > 0 ||
                      selectedSpec.latestDriftDiff.removedMust.length > 0 ||
                      selectedSpec.latestDriftDiff.removedMustNot.length > 0) && (
                      <div>
                        <strong style={{ fontSize: 12 }}>
                          {`Requirement Changes (v${selectedSpec.latestDriftDiff.fromVersion} → v${selectedSpec.latestDriftDiff.toVersion})`}
                        </strong>
                        <ul className="sg-rule-list">
                          {selectedSpec.latestDriftDiff.addedMust.slice(0, 2).map((r, i) => (
                            <li key={`am-${i}`}>+ MUST: {r}</li>
                          ))}
                          {selectedSpec.latestDriftDiff.addedMustNot.slice(0, 2).map((r, i) => (
                            <li key={`amn-${i}`}>+ MUST NOT: {r}</li>
                          ))}
                          {selectedSpec.latestDriftDiff.removedMust.slice(0, 2).map((r, i) => (
                            <li key={`rm-${i}`}>- MUST: {r}</li>
                          ))}
                          {selectedSpec.latestDriftDiff.removedMustNot.slice(0, 2).map((r, i) => (
                            <li key={`rmn-${i}`}>- MUST NOT: {r}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                  {selectedSpec.mustRules.length > 0 && (
                    <div>
                      <strong style={{ fontSize: 12 }}>MUST Rules</strong>
                      <ul className="sg-rule-list">
                        {selectedSpec.mustRules.slice(0, 3).map((r, i) => (
                          <li key={i}>{r}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {selectedSpec.mustNotRules.length > 0 && (
                    <div>
                      <strong style={{ fontSize: 12 }}>MUST NOT Rules</strong>
                      <ul className="sg-rule-list">
                        {selectedSpec.mustNotRules.slice(0, 3).map((r, i) => (
                          <li key={i}>{r}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <button
                    type="button"
                    className="sg-btn sg-btn-primary"
                    disabled={busy}
                    onClick={() => void handleResyncSpecTickets(selectedSpec.pageId)}
                  >
                    {busy ? 'Re-syncing...' : 'Re-sync Affected Tickets'}
                  </button>
                  {selectedSpec.lifecycleStatus === 'SUPERSEDED' &&
                    selectedSpec.supersededByRef && (
                      <button
                        type="button"
                        className="sg-btn"
                        disabled={busy}
                        onClick={() =>
                          void handleMigrateSuperseded(selectedSpec.pageId)
                        }
                      >
                        {`Migrate Active Tickets → ${selectedSpec.supersededByRef}`}
                      </button>
                    )}
                </>
              ) : (
                <div className="sg-empty">
                  <span>Select a spec node to inspect its Blast Radius.</span>
                </div>
              )}
            </aside>
          </div>

          {(() => {
            const outdatedSpecs = (data?.specs ?? []).filter(
              (s) =>
                s.lifecycleStatus === 'DEPRECATED' ||
                s.lifecycleStatus === 'SUPERSEDED'
            );
            const unlinkedSpecs = data?.unlinkedSpecs ?? [];
            if (outdatedSpecs.length === 0 && unlinkedSpecs.length === 0) {
              return null;
            }
            return (
              <div className="sg-coverage-grid">
                {outdatedSpecs.length > 0 && (
                  <div className="sg-coverage-card">
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 8,
                      }}
                    >
                      <strong style={{ fontSize: 13 }}>
                        Outdated Specs on Open Tickets ({outdatedSpecs.length})
                      </strong>
                      <button
                        type="button"
                        className="sg-btn"
                        disabled={busy}
                        onClick={() => void handleDismissOutdatedAcrossProject()}
                      >
                        Dismiss Across Tickets
                      </button>
                    </div>
                    {outdatedSpecs.map((s) => (
                      <div
                        key={s.pageId}
                        style={{
                          fontSize: 12.5,
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          gap: 8,
                          flexWrap: 'wrap',
                        }}
                      >
                        <div>
                          <span className="sg-lozenge sg-loz-warning">
                            {s.lifecycleStatus}
                          </span>{' '}
                          <button
                            type="button"
                            className="sg-link"
                            onClick={() => handleOpenExternal(s.url)}
                          >
                            {s.title}
                          </button>{' '}
                          <span className="sg-subtitle">
                            ({s.affectedTicketKeys.join(', ')})
                          </span>
                        </div>
                        {s.lifecycleStatus === 'SUPERSEDED' && s.supersededByRef && (
                          <button
                            type="button"
                            className="sg-btn"
                            disabled={busy}
                            onClick={() => void handleMigrateSuperseded(s.pageId)}
                          >
                            {`Migrate → ${s.supersededByRef}`}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {unlinkedSpecs.length > 0 && (
                  <div className="sg-coverage-card">
                    <strong style={{ fontSize: 13 }}>
                      Orphaned Specs ({unlinkedSpecs.length} with 0 tickets)
                    </strong>
                    {unlinkedSpecs.slice(0, 6).map((u) => (
                      <div key={u.pageId} style={{ fontSize: 12.5 }}>
                        <span className="sg-lozenge sg-loz-default">
                          {formatDocType(u.docType)}
                        </span>{' '}
                        <button
                          type="button"
                          className="sg-link"
                          onClick={() => handleOpenExternal(u.url)}
                        >
                          {u.title}
                        </button>{' '}
                        <span className="sg-subtitle">({u.spaceKey})</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })()}
        </section>
      )}

      {tab === 'governance' && (
        <section className="sg-surface">
          <div className="sg-filter-bar">
            <div className="sg-chip-row">
              {(
                [
                  'ALL',
                  'CONFLICT',
                  'SHIPPED_DRIFT',
                  'EXPIRED_WAIVER',
                  'DRIFT',
                  'UNCOVERED_RISK',
                ] as HealthFilter[]
              ).map((hf) => (
                <button
                  key={`gov-${hf}`}
                  type="button"
                  className={`sg-chip ${healthFilter === hf ? 'active' : ''}`}
                  onClick={() => setHealthFilter(hf)}
                >
                  {hf === 'ALL'
                    ? 'All Tickets'
                    : hf === 'CONFLICT'
                      ? 'Conflicts'
                      : hf === 'SHIPPED_DRIFT'
                        ? 'Shipped Drift'
                        : hf === 'EXPIRED_WAIVER'
                          ? 'Expired Waivers'
                          : hf === 'DRIFT'
                            ? 'Spec Drift'
                            : `Uncovered High-Risk (${data?.totals.uncoveredHighRiskTickets ?? 0})`}
                </button>
              ))}
            </div>
          </div>

          {(data?.expiredWaiverQueue.length ?? 0) > 0 &&
            (healthFilter === 'ALL' || healthFilter === 'EXPIRED_WAIVER') && (
            <div className="sg-triage-card">
              <strong style={{ fontSize: 13.5, color: 'var(--ds-text-danger, #ae2e24)' }}>
                Expired Rule Waivers ({data?.expiredWaiverQueue.length} expired)
              </strong>
              {data?.expiredWaiverQueue.map((ew, idx) => (
                <div key={`ew-${ew.issueKey}-${ew.pageId}-${idx}`} className="sg-triage-item">
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                    <div>
                      <button
                        type="button"
                        className="sg-link"
                        onClick={() => handleOpenTicket(ew.issueKey)}
                      >
                        {ew.issueKey}
                      </button>
                      {ew.issueSummary && (
                        <span style={{ fontSize: 12.5, fontWeight: 500 }}>
                          {' '}
                          — {ew.issueSummary}
                        </span>
                      )}{' '}
                      <span className="sg-lozenge sg-loz-danger">
                        Expired {ew.expiresAt}
                      </span>{' '}
                      {ew.followUpIssueKey && (
                        <button
                          type="button"
                          className="sg-lozenge sg-loz-info"
                          style={{ border: 'none', cursor: 'pointer' }}
                          onClick={() => handleOpenTicket(ew.followUpIssueKey!)}
                        >
                          Follow-up: {ew.followUpIssueKey}
                        </button>
                      )}
                    </div>
                    <span style={{ fontSize: 12.5 }}>
                      <strong>{ew.docTitle}</strong> ({ew.ruleType}): {ew.ruleText}
                    </span>
                    <span className="sg-subtitle">
                      Waived by {ew.waivedBy} · Reason: &ldquo;{ew.reason}&rdquo;
                    </span>
                  </div>
                  <button
                    type="button"
                    className="sg-btn"
                    onClick={() => handleOpenTicket(ew.issueKey)}
                  >
                    Open
                  </button>
                </div>
              ))}
            </div>
          )}

          {(data?.uncoveredHighRiskTickets.length ?? 0) > 0 &&
            (healthFilter === 'ALL' || healthFilter === 'UNCOVERED_RISK') && (
              <div className="sg-coverage-card" style={{ marginBottom: 14 }}>
                <strong style={{ fontSize: 13.5 }}>
                  Shadow Architecture — Uncovered High-Risk Tickets (
                  {data?.uncoveredHighRiskTickets.length} with 0 linked specs)
                </strong>
                {data?.uncoveredHighRiskTickets.map((u) => (
                  <div key={`risk-${u.issueKey}`} className="sg-triage-item">
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <div>
                        <button
                          type="button"
                          className="sg-link"
                          onClick={() => handleOpenTicket(u.issueKey)}
                        >
                          {u.issueKey}
                        </button>{' '}
                        {u.statusName && (
                          <span className="sg-lozenge sg-loz-default">
                            {u.statusName}
                          </span>
                        )}{' '}
                        <span style={{ fontSize: 12.5, fontWeight: 500 }}>
                          {u.summary}
                        </span>
                      </div>
                      <div className="sg-spec-pills">
                        {u.matchedRiskKeywords.map((kw) => (
                          <span key={kw} className="sg-lozenge sg-loz-warning">
                            Risk: {kw}
                          </span>
                        ))}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="sg-btn sg-btn-primary"
                      disabled={busy}
                      onClick={() => void handleResyncTicket(u.issueKey)}
                    >
                      Scan &amp; Govern
                    </button>
                  </div>
                ))}
              </div>
            )}

          {healthFilter === 'UNCOVERED_RISK' &&
            (data?.uncoveredHighRiskTickets.length ?? 0) === 0 && (
              <div className="sg-empty">
                <strong>No uncovered high-risk tickets found</strong>
                <span>
                  All recent open high-risk tickets in scope already have SpecGuard
                  coverage.
                </span>
              </div>
            )}

          {(data?.shippedDriftQueue.length ?? 0) > 0 &&
            (healthFilter === 'ALL' ||
              healthFilter === 'SHIPPED_DRIFT' ||
              healthFilter === 'DRIFT') && (
            <div className="sg-triage-card">
              <strong style={{ fontSize: 13.5, color: 'var(--ds-text-danger, #ae2e24)' }}>
                Shipped Feature Drift ({data?.shippedDriftQueue.length} post-implementation
                spec change(s))
              </strong>
              {data?.shippedDriftQueue.map((item) => (
                <div key={`${item.issueKey}-${item.pageId}`} className="sg-triage-item">
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    <div>
                      <button
                        type="button"
                        className="sg-link"
                        onClick={() => handleOpenTicket(item.issueKey)}
                      >
                        {item.issueKey}
                      </button>
                      {item.issueSummary && (
                        <span style={{ fontSize: 12.5, fontWeight: 500 }}>
                          {' '}
                          — {item.issueSummary}
                        </span>
                      )}{' '}
                      <span className="sg-lozenge sg-loz-danger">
                        {item.issueStatusName ?? item.complianceStatus}
                      </span>{' '}
                      <span className="sg-lozenge sg-loz-warning">
                        {`v${item.fromVersion} → v${item.toVersion}`}
                      </span>
                    </div>
                    <span style={{ fontSize: 12.5 }}>
                      <strong>{item.specTitle}</strong> changed after implementation.
                    </span>
                    {item.addedRules.slice(0, 2).map((r, idx) => (
                      <span key={`add-${idx}`} style={{ fontSize: 12 }}>
                        + Added {r}
                      </span>
                    ))}
                    {item.removedRules.slice(0, 2).map((r, idx) => (
                      <span key={`rem-${idx}`} style={{ fontSize: 12 }}>
                        - Removed {r}
                      </span>
                    ))}
                    {item.affectedFiles.length > 0 && (
                      <span className="sg-subtitle">
                        Verified code: {item.affectedFiles.join(', ')}
                      </span>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                    <button
                      type="button"
                      className="sg-btn"
                      onClick={() => handleOpenTicket(item.issueKey)}
                    >
                      Open
                    </button>
                    <button
                      type="button"
                      className="sg-btn sg-btn-primary"
                      disabled={busy}
                      onClick={() =>
                        void handleCreateRemediation(item.issueKey, item.pageId)
                      }
                    >
                      Create Remediation
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {(data?.conflictQueue.length ?? 0) > 0 &&
            (healthFilter === 'ALL' || healthFilter === 'CONFLICT') && (
            <div className="sg-triage-card">
              <strong style={{ fontSize: 13.5, color: 'var(--ds-text-danger, #ae2e24)' }}>
                Conflict Triage Queue ({data?.conflictQueue.length} unresolved)
              </strong>
              {data?.conflictQueue.map((c) => (
                <div key={`${c.issueKey}-${c.id}`} className="sg-triage-item">
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                    <div>
                      <button
                        type="button"
                        className="sg-link"
                        onClick={() => handleOpenTicket(c.issueKey)}
                      >
                        {c.issueKey}
                      </button>
                      {c.issueSummary && (
                        <span style={{ fontSize: 12.5, fontWeight: 500 }}>
                          {' '}
                          — {c.issueSummary}
                        </span>
                      )}{' '}
                      <span className="sg-lozenge sg-loz-danger">{c.detectedBy}</span>
                    </div>
                    <span style={{ fontSize: 12.5 }}>{c.summary}</span>
                    {c.recommendation && (
                      <span className="sg-subtitle">{c.recommendation}</span>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                    <button
                      type="button"
                      className="sg-btn"
                      onClick={() => handleOpenTicket(c.issueKey)}
                    >
                      Open
                    </button>
                    {rovoAvailable && (
                      <button
                        type="button"
                        className="sg-btn sg-btn-primary"
                        onClick={() =>
                          void handleRovoAsk(
                            `Audit ${c.issueKey} and resolve conflict: ${c.summary}`
                          )
                        }
                      >
                        Ask Rovo
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {healthFilter !== 'UNCOVERED_RISK' && activeFilterLabel && (
            <div className="sg-active-filter-bar">
              <span>
                Showing <strong>{filteredTickets.length}</strong> of{' '}
                <strong>{data?.totals.tickets ?? 0}</strong> ticket(s) for filter:{' '}
                <strong>{activeFilterLabel}</strong>
              </span>
              <button type="button" className="sg-btn" onClick={resetFilters}>
                Reset Filters
              </button>
            </div>
          )}

          {healthFilter === 'UNCOVERED_RISK' ? null : filteredTickets.length === 0 ? (
            (data?.totals.tickets ?? 0) > 0 && activeFilterLabel ? (
              <div className="sg-empty">
                <strong>{`No tickets match "${activeFilterLabel}"`}</strong>
                <span>Reset filters to view all tracked Jira tickets.</span>
                <button
                  type="button"
                  className="sg-btn sg-btn-primary"
                  style={{ marginTop: 6 }}
                  onClick={resetFilters}
                >
                  Reset Filters
                </button>
              </div>
            ) : (
              <div className="sg-empty">
                <strong>No tracked Jira tickets yet</strong>
                <span>
                  Open a Jira ticket or run 1-Click Full Demo Setup in Project Settings.
                </span>
              </div>
            )
          ) : (
            <table className="sg-table">
              <thead>
                <tr>
                  <th>Ticket &amp; Linked Specs</th>
                  <th>Project</th>
                  <th>Conflicts</th>
                  <th>Drift</th>
                  <th>Waivers</th>
                  <th>Agent Verification</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredTickets.map((t) => (
                  <tr key={t.issueKey}>
                    <td>
                      <div>
                        <button
                          type="button"
                          className="sg-link"
                          onClick={() => handleOpenTicket(t.issueKey)}
                        >
                          {t.issueKey}
                        </button>
                        {t.issueStatusName && (
                          <span
                            className={`sg-lozenge ${
                              t.issueStatusCategory === 'done'
                                ? 'sg-loz-success'
                                : 'sg-loz-default'
                            }`}
                            style={{ marginLeft: 6 }}
                          >
                            {t.issueStatusName}
                          </span>
                        )}
                        {t.issueSummary && (
                          <span style={{ fontSize: 12.5, marginLeft: 6 }}>
                            {t.issueSummary.length > 68
                              ? `${t.issueSummary.slice(0, 65)}...`
                              : t.issueSummary}
                          </span>
                        )}
                      </div>
                      {t.linkedSpecs.length > 0 && (
                        <div className="sg-spec-pills">
                          {t.linkedSpecs.map((ls) => (
                            <span
                              key={ls.pageId}
                              className={`sg-lozenge ${
                                ls.isConflict
                                  ? 'sg-loz-danger'
                                  : ls.isOutdated
                                    ? 'sg-loz-warning'
                                    : 'sg-loz-info'
                              }`}
                            >
                              {ls.title.split(':')[0]}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td>{t.projectKey}</td>
                    <td>
                      <span
                        className={`sg-lozenge ${
                          t.activeConflictCount > 0 ? 'sg-loz-danger' : 'sg-loz-success'
                        }`}
                      >
                        {t.activeConflictCount > 0
                          ? `${t.activeConflictCount} High`
                          : 'None'}
                      </span>
                    </td>
                    <td>
                      <span
                        className={`sg-lozenge ${
                          t.hasShippedDrift
                            ? 'sg-loz-danger'
                            : t.driftCount > 0
                              ? 'sg-loz-warning'
                              : 'sg-loz-default'
                        }`}
                      >
                        {t.hasShippedDrift
                          ? `Shipped Drift (${t.driftCount})`
                          : t.driftCount > 0
                            ? `${t.driftCount} Stale`
                            : 'Current'}
                      </span>
                    </td>
                    <td>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                        <span>{t.waivedRuleCount}</span>
                        {t.expiredWaiverCount > 0 && (
                          <span className="sg-lozenge sg-loz-danger">
                            {t.expiredWaiverCount} Expired
                          </span>
                        )}
                      </div>
                    </td>
                    <td>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                        <span
                          className={`sg-lozenge ${
                            t.complianceStatus === 'PASSED'
                              ? 'sg-loz-success'
                              : t.complianceStatus === 'FAILED'
                                ? 'sg-loz-danger'
                                : t.complianceStatus === 'PARTIAL'
                                  ? 'sg-loz-warning'
                                  : 'sg-loz-default'
                          }`}
                        >
                          {t.complianceStatus}
                        </span>
                        {t.complianceOutdated && (
                          <span className="sg-lozenge sg-loz-warning">Outdated</span>
                        )}
                      </div>
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          type="button"
                          className="sg-btn"
                          disabled={busy}
                          onClick={() => void handleResyncTicket(t.issueKey)}
                        >
                          Re-scan
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}

      {tab === 'audit' && (
        <section>
          <div className="sg-rule-strip">
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, fontSize: 13 }}>
              <span>
                <strong>{data?.ruleStats.activeRulesEnforced ?? 0}</strong> Active Rules
                Enforced
              </span>
              <span>
                <strong>{data?.ruleStats.customRulesCount ?? 0}</strong> Custom Ticket
                Rules
              </span>
              <span>
                <strong>{data?.ruleStats.waivedRulesCount ?? 0}</strong> Waived Rules
              </span>
              <span>
                <strong>{data?.ruleStats.agentChecksPassed ?? 0}</strong> Agent Checks
                Passed
              </span>
            </div>
            <button
              type="button"
              className="sg-btn sg-btn-primary"
              disabled={!data}
              onClick={() => void handleCopyReport()}
            >
              {showReport
                ? 'Hide / Copy Executive Report'
                : 'Copy / View Executive Report (Markdown)'}
            </button>
          </div>

          {showReport && data && (
            <pre className="sg-report-box">{formatExecutiveGovernanceReport(data)}</pre>
          )}

          <div className="sg-audit-grid">
          <div className="sg-surface">
            <h3 style={{ marginTop: 0 }}>
              Auditable Rule Waivers ({data?.waivers.length ?? 0})
            </h3>
            {(data?.waiverHotspots.length ?? 0) > 0 && (
              <div className="sg-coverage-card" style={{ marginBottom: 12 }}>
                <strong style={{ fontSize: 12.5 }}>
                  Most-Waived Rules (Hotspots — Review Spec)
                </strong>
                {data?.waiverHotspots.map((h) => (
                  <div
                    key={`hs-${h.pageId}-${h.ruleKey}`}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 2,
                      fontSize: 12,
                    }}
                  >
                    <div>
                      <span className="sg-lozenge sg-loz-danger">
                        Hotspot · Waived {h.waiverCount}x — review spec
                      </span>{' '}
                      <strong>{h.docTitle}</strong> ({h.ruleType})
                    </div>
                    <span>{h.ruleText}</span>
                    <span className="sg-subtitle">
                      Tickets: {h.ticketKeys.join(', ')}
                    </span>
                  </div>
                ))}
              </div>
            )}
            {(data?.waivers.length ?? 0) === 0 ? (
              <div className="sg-empty">
                <span>No rule waivers recorded yet.</span>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {data?.waivers.map((w, idx) => (
                  <div key={`${w.issueKey}-${w.pageId}-${idx}`} className="sg-audit-item">
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        gap: 8,
                        flexWrap: 'wrap',
                      }}
                    >
                      <button
                        type="button"
                        className="sg-link"
                        onClick={() => handleOpenTicket(w.issueKey)}
                      >
                        {w.issueKey}
                      </button>
                      <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                        <span
                          className={`sg-lozenge ${
                            w.isExpired ? 'sg-loz-danger' : 'sg-loz-warning'
                          }`}
                        >
                          {w.isExpired ? `${w.ruleType} EXPIRED` : `${w.ruleType} WAIVED`}
                        </span>
                        {w.expiresAt && (
                          <span className="sg-lozenge sg-loz-default">
                            {w.isExpired
                              ? `Expired ${w.expiresAt.slice(0, 10)}`
                              : `Exp ${w.expiresAt.slice(0, 10)}`}
                          </span>
                        )}
                        {w.followUpIssueKey && (
                          <button
                            type="button"
                            className="sg-lozenge sg-loz-info"
                            style={{ border: 'none', cursor: 'pointer' }}
                            onClick={() => handleOpenTicket(w.followUpIssueKey!)}
                          >
                            Follow-up: {w.followUpIssueKey}
                          </button>
                        )}
                      </div>
                    </div>
                    <strong style={{ fontSize: 12.5 }}>{w.docTitle}</strong>
                    <span style={{ fontSize: 12.5 }}>{w.ruleText}</span>
                    <span className="sg-subtitle">
                      By {w.waivedBy} · {w.waivedAt.slice(0, 10)} · Reason: &ldquo;
                      {w.reason}&rdquo;
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="sg-surface">
            <h3 style={{ marginTop: 0 }}>
              Agent Compliance Reports ({data?.complianceReports.length ?? 0})
            </h3>
            {(data?.complianceReports.length ?? 0) === 0 ? (
              <div className="sg-empty">
                <span>
                  No coding-agent reports submitted yet via{' '}
                  <code>submit-compliance-report</code>.
                </span>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {data?.complianceReports.map((r, idx) => (
                  <div key={`${r.issueKey}-${idx}`} className="sg-audit-item">
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        gap: 8,
                      }}
                    >
                      <button
                        type="button"
                        className="sg-link"
                        onClick={() => handleOpenTicket(r.issueKey)}
                      >
                        {r.issueKey}
                      </button>
                      <span
                        className={`sg-lozenge ${
                          r.overallStatus === 'PASSED'
                            ? 'sg-loz-success'
                            : r.overallStatus === 'FAILED'
                              ? 'sg-loz-danger'
                              : 'sg-loz-warning'
                        }`}
                      >
                        {r.overallStatus}
                      </span>
                    </div>
                    <span style={{ fontSize: 12.5 }}>
                      <strong>{r.agentName}</strong> · {r.passCount} pass, {r.failCount}{' '}
                      fail, {r.waivedCount} waived
                    </span>
                    <span style={{ fontSize: 12.5 }}>{r.summary}</span>
                    <span className="sg-subtitle">{r.submittedAt.slice(0, 10)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
        </section>
      )}
    </div>
  );
}
