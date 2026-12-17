import React from 'react';
import type { HealthSummary } from '../lib/health';
import { BusyButton, RefreshIcon, ShieldLogo } from './ui';

export type HubView = 'map' | 'queue' | 'tickets' | 'audit';

const VIEWS: Array<{ id: HubView; label: string }> = [
  { id: 'map', label: 'Map' },
  { id: 'queue', label: 'Queue' },
  { id: 'tickets', label: 'Tickets' },
  { id: 'audit', label: 'Audit' },
];

interface TopBarProps {
  view: HubView;
  onView: (view: HubView) => void;
  projects: string[];
  projectKey: string;
  lockedProject: string | null;
  onProject: (key: string) => void;
  summary: HealthSummary | null;
  rescanning: boolean;
  onRescanAll: () => void;
}

export function TopBar({
  view,
  onView,
  projects,
  projectKey,
  lockedProject,
  onProject,
  summary,
  rescanning,
  onRescanAll,
}: TopBarProps) {
  const problems = summary ? summary.blocking + summary.review : 0;
  return (
    <header className="sg-topbar">
      <div className="sg-topbar-side">
        <ShieldLogo />
        <span className="sg-brand">SpecGuard</span>
        <span className="sg-crumb-sep">/</span>
        {lockedProject ? (
          <span className="sg-subtle">{lockedProject}</span>
        ) : (
          <label>
            <span className="sg-sr">Project</span>
            <select className="sg-select" value={projectKey} onChange={(e) => onProject(e.target.value)}>
              <option value="">All projects</option>
              {projects.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      <nav aria-label="Views" className="sg-segment">
        {VIEWS.map((v) => (
          <button
            key={v.id}
            type="button"
            aria-current={view === v.id ? 'page' : undefined}
            onClick={() => onView(v.id)}
          >
            {v.label}
          </button>
        ))}
      </nav>

      <div className="sg-topbar-side end">
        {summary && (
          <button
            type="button"
            className={`sg-status ${summary.blocking > 0 ? 'has-block' : problems === 0 ? 'clear' : ''}`}
            onClick={() => onView('queue')}
          >
            {problems === 0 ? (
              <span>All rules met</span>
            ) : (
              <>
                {summary.blocking > 0 && (
                  <span className="sg-level-block sg-num">{summary.blocking} blocking</span>
                )}
                {summary.review > 0 && (
                  <span className="sg-level-warn sg-num">{summary.review} to review</span>
                )}
              </>
            )}
          </button>
        )}
        <BusyButton busy={rescanning} className="sg-btn ghost" onClick={onRescanAll} label="Re-scan all tickets">
          <RefreshIcon />
          {rescanning ? 'Scanning…' : 'Re-scan'}
        </BusyButton>
      </div>
    </header>
  );
}
