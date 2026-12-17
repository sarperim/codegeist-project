import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { DocType, HubOverviewResponse } from '../../../../src/shared/types';
import { type Focus, layoutGraph } from '../lib/graph';
import { expiredWaiverPageIds, type HealthSummary, type QueueItem } from '../lib/health';
import type { HubActions } from '../hooks/useHub';
import { Inspector } from './Inspector';
import { Mark, Tag, formatDocType, specCode, specName } from './ui';

interface MapViewProps {
  data: HubOverviewResponse;
  queue: QueueItem[];
  summary: HealthSummary;
  focus: Focus | null;
  ruleId: string | null;
  onFocus: (focus: Focus | null) => void;
  onRule: (ruleId: string | null) => void;
  actions: HubActions;
  busyKey: string | null;
  rovoAvailable: boolean;
  onOpenQueue: () => void;
}

const DOC_TYPES: Array<'ALL' | DocType> = ['ALL', 'ADR', 'BA_SPEC', 'ARCHITECTURE', 'SECURITY'];

export function MapView(props: MapViewProps) {
  const { data, focus, ruleId, onFocus, onRule } = props;
  const [problemsOnly, setProblemsOnly] = useState(false);
  const [docType, setDocType] = useState<'ALL' | DocType>('ALL');
  const [expanded, setExpanded] = useState({ specs: false, rules: false, tickets: false });
  const [hovered, setHovered] = useState<string | null>(null);
  const [canvasWidth, setCanvasWidth] = useState<number | undefined>(undefined);
  const canvasRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = canvasRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w) setCanvasWidth(Math.floor(w));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const expired = useMemo(() => expiredWaiverPageIds(data), [data]);
  const presentTypes = useMemo(() => new Set(data.specs.map((s) => s.docType)), [data.specs]);
  const graph = useMemo(
    () =>
      layoutGraph({
        specs: data.specs,
        tickets: data.tickets,
        expiredWaiverPageIds: expired,
        focus,
        ruleId,
        problemsOnly,
        docType,
        expanded,
        width: canvasWidth,
      }),
    [data.specs, data.tickets, expired, focus, ruleId, problemsOnly, docType, expanded, canvasWidth]
  );

  const selectRule = graph.rules.find((r) => r.id === ruleId) ?? null;

  return (
    <div className="sg-map">
      <div className="sg-canvas" ref={canvasRef}>
        <div className="sg-canvas-bar">
          <div className="sg-segment small" role="group" aria-label="Show">
            <button type="button" aria-pressed={!problemsOnly} onClick={() => setProblemsOnly(false)}>
              Everything
            </button>
            <button
              type="button"
              aria-pressed={problemsOnly}
              onClick={() => {
                setProblemsOnly(true);
                onFocus(null);
              }}
            >
              Problems only
            </button>
          </div>
          {presentTypes.size > 1 && (
            <label>
              <span className="sg-sr">Spec type</span>
              <select
                className="sg-select"
                value={docType}
                onChange={(e) => setDocType(e.target.value as 'ALL' | DocType)}
              >
                {DOC_TYPES.filter((t) => t === 'ALL' || presentTypes.has(t)).map((t) => (
                  <option key={t} value={t}>
                    {t === 'ALL' ? 'All spec types' : formatDocType(t)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <span className="sg-muted" style={{ fontSize: 12 }}>
            {focus ? 'Click the selected item again, or press Esc, to step back.' : 'Click a spec or ticket to trace its rules.'}
          </span>
        </div>

        {graph.specs.length === 0 && graph.tickets.length === 0 ? (
          <div className="sg-empty">
            <h2>{problemsOnly ? 'Nothing needs attention' : 'No matches for this filter'}</h2>
            <p>{problemsOnly ? 'Every tracked spec and ticket is healthy.' : 'Try another spec type.'}</p>
            <button
              type="button"
              className="sg-btn"
              onClick={() => {
                setProblemsOnly(false);
                setDocType('ALL');
              }}
            >
              Show everything
            </button>
          </div>
        ) : (
          <div
            className={`sg-graph${!focus && graph.edges.length > 40 ? ' busy' : ''}${hovered && !focus ? ' hovering' : ''}`}
            style={{ width: graph.width, height: graph.height }}
            onMouseLeave={() => setHovered(null)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') onFocus(null);
            }}
          >
            <div className="sg-lane-head" style={{ left: graph.lanes.specs.x, width: graph.lanes.specs.w }}>
              <strong>Specs</strong>
              <span className="sg-num">Confluence pages · {graph.totals.specs}</span>
            </div>
            {graph.rulesOpen && (
              <div className="sg-lane-head rules" style={{ left: graph.lanes.rules.x, width: graph.lanes.rules.w }}>
                <strong>Rules</strong>
                <span className="sg-num">MUST and MUST NOT lines · {graph.totals.rules}</span>
              </div>
            )}
            <div className="sg-lane-head" style={{ left: graph.lanes.tickets.x, width: graph.lanes.tickets.w }}>
              <strong>Tickets</strong>
              <span className="sg-num">Jira issues bound by them · {graph.totals.tickets}</span>
            </div>

            <svg className="sg-edges" width={graph.width} height={graph.height} aria-hidden="true">
              {graph.edges.map((e) => (
                <path
                  key={e.id}
                  d={e.d}
                  className={`sg-edge ${e.tone}${e.faded ? ' faded' : ''}${e.dashed ? ' dashed' : ''}${
                    hovered && !focus && e.ends.includes(hovered) ? ' hot' : ''
                  }`}
                />
              ))}
            </svg>

            {graph.specs.map((s) => (
              <button
                key={s.id}
                type="button"
                className={`sg-node ${s.level}${s.selected ? ' selected' : ''}${s.dim ? ' dim' : ''}${
                  s.spec.lifecycleStatus === 'SUPERSEDED' ? ' dashed' : ''
                }`}
                style={{ left: s.x, top: s.y, width: s.w, height: s.h }}
                aria-pressed={s.selected}
                onMouseEnter={() => setHovered(s.id)}
                onFocus={() => setHovered(s.id)}
                onClick={() => {
                  onRule(null);
                  onFocus(s.selected ? null : { kind: 'spec', id: s.id });
                }}
              >
                <span className="sg-node-meta">
                  <Mark level={s.level} />
                  {specCode(s.spec.title) && <span className="sg-mono sg-subtle">{specCode(s.spec.title)}</span>}
                  <span>
                    {formatDocType(s.spec.docType)}
                    {s.spec.latestPageVersion ? ` · v${s.spec.latestPageVersion}` : ''}
                  </span>
                  <Tag level={s.level}>{s.tag}</Tag>
                </span>
                <span className="sg-node-title" title={s.spec.title}>
                  {specName(s.spec.title)}
                </span>
              </button>
            ))}

            {graph.rules.map((r) => (
              <button
                key={r.id}
                type="button"
                className={`sg-node rule ${r.level}${r.selected ? ' selected' : ''}${r.dim ? ' dim' : ''}`}
                style={{ left: r.x, top: r.y, width: r.w, height: r.h }}
                aria-pressed={r.selected}
                title={`${r.ruleType} ${r.text}`}
                onMouseEnter={() => setHovered(r.id)}
                onFocus={() => setHovered(r.id)}
                onClick={() => onRule(r.selected ? null : r.id)}
              >
                {r.level !== 'ok' && <Mark level={r.level} />}
                <span className={`sg-rule-kind${r.ruleType === 'MUST NOT' ? ' not' : ''}`}>{r.ruleType}</span>
                <span className="sg-rule-text">{r.text}</span>
                {r.isNew && <Tag level={r.level === 'ok' ? 'warn' : r.level}>new</Tag>}
              </button>
            ))}

            {graph.tickets.map((t) => (
              <button
                key={t.id}
                type="button"
                className={`sg-node ${t.level}${t.selected ? ' selected' : ''}${t.dim ? ' dim' : ''}`}
                style={{ left: t.x, top: t.y, width: t.w, height: t.h }}
                aria-pressed={t.selected}
                onMouseEnter={() => setHovered(t.id)}
                onFocus={() => setHovered(t.id)}
                onClick={() => {
                  onRule(null);
                  onFocus(t.selected ? null : { kind: 'ticket', id: t.id });
                }}
              >
                <span className="sg-node-meta">
                  <Mark level={t.level} />
                  <span className="sg-mono sg-subtle">{t.id}</span>
                  <span>{t.ticket.issueStatusName}</span>
                  <Tag level={t.level}>{t.level === 'ok' ? '' : t.tag}</Tag>
                </span>
                <span className="sg-node-title" style={{ fontWeight: 400 }} title={t.ticket.issueSummary}>
                  {t.ticket.issueSummary ?? t.id}
                </span>
              </button>
            ))}

            {graph.stubs.map((s) => (
              <button
                key={s.lane}
                type="button"
                className="sg-stub"
                style={{ left: s.x, top: s.y, width: s.w, height: s.h }}
                onClick={() => setExpanded((prev) => ({ ...prev, [s.lane]: !prev[s.lane] }))}
              >
                {s.expanded ? 'Show fewer' : `Show ${s.hidden} more ${s.lane}`}
              </button>
            ))}
          </div>
        )}

        <div className="sg-legend" aria-label="Legend">
          <span><span className="sg-swatch block" />Blocking: fails the compliance gate</span>
          <span><span className="sg-swatch warn" />Review: spec changed or waiver ran out</span>
          <span><span className="sg-swatch" />Healthy</span>
          <span><span className="sg-swatch dashed" />Superseded</span>
        </div>
      </div>

      <Inspector {...props} rule={selectRule} />
    </div>
  );
}
