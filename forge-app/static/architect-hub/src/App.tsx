import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { formatExecutiveGovernanceReport } from '../../../src/shared/governanceReport';
import { AuditView } from './components/AuditView';
import { MapView } from './components/MapView';
import { QueueView } from './components/QueueView';
import { ReportModal } from './components/ReportModal';
import { type RovoContext, RovoComposer } from './components/RovoComposer';
import { TicketsView } from './components/TicketsView';
import { type HubView, TopBar } from './components/TopBar';
import { specCode } from './components/ui';
import { useHub } from './hooks/useHub';
import type { Focus } from './lib/graph';
import { rulesOf } from './lib/graph';
import { buildQueue, summarize } from './lib/health';

function LoadingState() {
  return (
    <div style={{ padding: '32px', display: 'grid', gridTemplateColumns: '264px 1fr 264px', gap: 64 }} aria-busy="true" aria-label="Loading">
      {[0, 1, 2].map((col) => (
        <div key={col} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {Array.from({ length: col === 1 ? 0 : 6 }).map((_, i) => (
            <div key={i} className="sg-skeleton" style={{ height: 50 }} />
          ))}
        </div>
      ))}
    </div>
  );
}

export default function App() {
  const hub = useHub();
  const { data } = hub;
  const [view, setView] = useState<HubView>('map');
  const [focus, setFocus] = useState<Focus | null>(null);
  const [ruleId, setRuleId] = useState<string | null>(null);
  const [queueSel, setQueueSel] = useState<string | null>(null);
  const [showReport, setShowReport] = useState(false);

  const queue = useMemo(() => (data ? buildQueue(data) : []), [data]);
  const summary = useMemo(() => (data ? summarize(queue, data) : null), [queue, data]);

  useEffect(() => {
    if (!data) return;
    if (focus?.kind === 'spec' && !data.specs.some((s) => s.pageId === focus.id)) setFocus(null);
    if (focus?.kind === 'ticket' && !data.tickets.some((t) => t.issueKey === focus.id)) setFocus(null);
  }, [data, focus]);

  const changeFocus = useCallback((next: Focus | null) => {
    setRuleId(null);
    setFocus(next);
  }, []);

  const showOnMap = useCallback((issueKey: string) => {
    setRuleId(null);
    setFocus({ kind: 'ticket', id: issueKey });
    setView('map');
  }, []);

  const projectLabel = hub.lockedProject || hub.projectKey || 'all projects';

  const rovoContext: RovoContext | null = useMemo(() => {
    if (!data) return null;
    if (view === 'queue') {
      const item = queue.find((q) => q.id === queueSel) ?? queue[0];
      return item
        ? { label: item.issueKey, describe: `${item.issueKey} (${item.tag}): ${item.title}. ${item.why}` }
        : null;
    }
    if (view !== 'map' || !focus) return null;
    if (ruleId) {
      const spec = data.specs.find((s) => ruleId.startsWith(`${s.pageId}#`));
      const rule = spec ? rulesOf(spec).find((r) => r.id === ruleId) : undefined;
      if (spec && rule) {
        return { label: `${specCode(spec.title) || 'Spec'} rule`, describe: `Rule "${rule.ruleType} ${rule.text}" from ${spec.title}.` };
      }
    }
    if (focus.kind === 'spec') {
      const s = data.specs.find((x) => x.pageId === focus.id);
      return s ? { label: specCode(s.title) || 'Spec', describe: `Spec ${s.title} (${s.url}), linked to ${s.affectedTicketKeys.join(', ') || 'no tickets'}.` } : null;
    }
    const t = data.tickets.find((x) => x.issueKey === focus.id);
    return t ? { label: t.issueKey, describe: `Jira ticket ${t.issueKey}: ${t.issueSummary ?? ''}` } : null;
  }, [data, view, queue, queueSel, focus, ruleId]);

  const suggestions = useMemo(() => {
    if (!rovoContext) {
      return summary && summary.blocking > 0
        ? ['What should we fix first?', `Summarize the ${summary.blocking} blocking issues`, 'Which rules get waived most?']
        : ['Which specs have no tickets?', 'Which rules get waived most?'];
    }
    const item = queue.find((q) => q.issueKey === rovoContext.label);
    if (item?.kind === 'CONFLICT') return [`Which spec should win on ${item.issueKey}?`, 'Draft a narrower rule'];
    if (item?.kind === 'SHIPPED_DRIFT') return ['What changed in the spec?', 'Which files break the new rule?'];
    if (item?.kind === 'EXPIRED_WAIVER') return ['Is this waived rule still needed?'];
    return [`Explain ${rovoContext.label} in plain words`, 'What breaks if this changes?'];
  }, [rovoContext, queue, summary]);

  const clearContext = () => changeFocus(null);

  const body = (() => {
    if (hub.loading && !data) return <LoadingState />;
    if (hub.loadError && !data) {
      return (
        <div className="sg-empty" role="alert">
          <h2>Couldn't load the Architect Hub</h2>
          <p>{hub.loadError}</p>
          <button type="button" className="sg-btn primary" onClick={() => void hub.reload()}>
            Try again
          </button>
        </div>
      );
    }
    if (!data || !summary) return null;
    if (data.specs.length === 0 && data.tickets.length === 0 && view !== 'audit') {
      return (
        <div className="sg-empty">
          <h2>Connect your specs to start</h2>
          <p>
            SpecGuard maps Confluence specs to the Jira tickets that must follow them. Choose spaces and labels in
            Project Settings, or run 1-Click Full Demo Setup there to load sample ADRs and tickets.
          </p>
          <button type="button" className="sg-btn" onClick={() => void hub.reload()}>
            Check again
          </button>
        </div>
      );
    }
    switch (view) {
      case 'queue':
        return (
          <QueueView
            queue={queue}
            summary={summary}
            selectedId={queueSel}
            onSelect={setQueueSel}
            onShowOnMap={showOnMap}
            onShowTickets={() => setView('tickets')}
            actions={hub}
            busyKey={hub.busyKey}
            rovoAvailable={hub.rovoAvailable}
          />
        );
      case 'tickets':
        return <TicketsView tickets={data.tickets} actions={hub} busyKey={hub.busyKey} />;
      case 'audit':
        return <AuditView data={data} actions={hub} onShowReport={() => setShowReport(true)} />;
      default:
        return (
          <MapView
            data={data}
            queue={queue}
            summary={summary}
            focus={focus}
            ruleId={ruleId}
            onFocus={changeFocus}
            onRule={setRuleId}
            actions={hub}
            busyKey={hub.busyKey}
            rovoAvailable={hub.rovoAvailable}
            onOpenQueue={() => setView('queue')}
          />
        );
    }
  })();

  return (
    <div className="sg-app">
      <TopBar
        view={view}
        onView={setView}
        projects={data?.projects ?? []}
        projectKey={hub.projectKey}
        lockedProject={hub.lockedProject}
        onProject={(key) => {
          changeFocus(null);
          setQueueSel(null);
          hub.changeProject(key);
        }}
        summary={summary}
        rescanning={hub.busyKey === 'all'}
        onRescanAll={() => void hub.resyncAll()}
      />
      <main className="sg-main">{body}</main>
      {data && (
        <RovoComposer
          available={hub.rovoAvailable}
          context={rovoContext}
          projectLabel={projectLabel}
          suggestions={suggestions}
          onClearContext={view === 'map' ? clearContext : undefined}
          onAsk={hub.askRovo}
          toast={hub.toast}
          onDismissToast={hub.dismissToast}
        />
      )}
      {showReport && data && (
        <ReportModal markdown={formatExecutiveGovernanceReport(data)} onClose={() => setShowReport(false)} />
      )}
    </div>
  );
}
