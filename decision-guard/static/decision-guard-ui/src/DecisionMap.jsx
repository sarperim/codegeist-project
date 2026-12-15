import React, { useState } from 'react';

const catColor = (cat) => {
  switch (cat) {
    case 'Security':
      return '#c9372c';
    case 'Architecture':
      return '#0c66e4';
    case 'Business Rule':
      return '#6e5dc6';
    case 'API Contract':
      return '#a54800';
    default:
      return '#0c66e4';
  }
};

export default function DecisionMap({ decisions, issues, onSelectDecision }) {
  const [hovered, setHovered] = useState(null); // { type: 'dec' | 'iss', id: string }

  const activeDecisions = decisions.filter((d) => d.status === 'Active').slice(0, 10);
  const shownIssues = (issues || []).slice(0, 10);

  if (activeDecisions.length === 0 || shownIssues.length === 0) {
    return (
      <div className="dg-empty">
        <strong style={{ color: '#172b4d' }}>Dependency Map needs decisions and Jira tickets</strong>
        <span style={{ fontSize: 12.5 }}>
          Import your .md decisions and create or seed Jira tickets to visualize the live
          architecture-to-ticket graph.
        </span>
      </div>
    );
  }

  const rowH = 56;
  const padY = 26;
  const maxRows = Math.max(activeDecisions.length, shownIssues.length);
  const svgHeight = Math.max(260, padY * 2 + maxRows * rowH);
  const svgWidth = 980;
  const leftX = 20;
  const nodeW = 310;
  const rightX = svgWidth - nodeW - 20;

  const decPos = {};
  activeDecisions.forEach((d, idx) => {
    const offset = ((maxRows - activeDecisions.length) * rowH) / 2;
    decPos[d.id] = {
      x: leftX,
      y: padY + offset + idx * rowH,
      cx: leftX + nodeW,
      cy: padY + offset + idx * rowH + 22
    };
  });

  const issPos = {};
  shownIssues.forEach((iss, idx) => {
    const offset = ((maxRows - shownIssues.length) * rowH) / 2;
    issPos[iss.key] = {
      x: rightX,
      y: padY + offset + idx * rowH,
      cx: rightX,
      cy: padY + offset + idx * rowH + 22
    };
  });

  const edges = [];
  for (const iss of shownIssues) {
    const conflictSet = new Set(iss.conflicts || []);
    const allIds = Array.from(new Set([...(iss.linkedIds || []), ...(iss.conflicts || [])]));
    for (const decId of allIds) {
      if (decPos[decId] && issPos[iss.key]) {
        edges.push({
          decId,
          issueKey: iss.key,
          isConflict: conflictSet.has(decId)
        });
      }
    }
  }

  const isEdgeHighlighted = (e) => {
    if (!hovered) return true;
    if (hovered.type === 'dec') return e.decId === hovered.id;
    if (hovered.type === 'iss') return e.issueKey === hovered.id;
    return true;
  };

  const isNodeHighlighted = (type, id) => {
    if (!hovered) return true;
    if (hovered.type === type && hovered.id === id) return true;
    if (hovered.type === 'dec' && type === 'iss') {
      return edges.some((e) => e.decId === hovered.id && e.issueKey === id);
    }
    if (hovered.type === 'iss' && type === 'dec') {
      return edges.some((e) => e.issueKey === hovered.id && e.decId === id);
    }
    return false;
  };

  return (
    <div className="dg-map-wrap">
      <div className="dg-map-head">
        <div>
          <strong style={{ fontSize: 13.5, color: '#172b4d' }}>
            Live Decision ↔ Ticket Dependency Map
          </strong>
          <div style={{ fontSize: 12, color: '#626f86' }}>
            Hover any decision or ticket to trace its impact chain. Click a decision to inspect.
          </div>
        </div>
        <div className="dg-meta-row" style={{ fontSize: 11.5, color: '#44546f' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <span style={{ width: 16, height: 2, background: '#1f845a', display: 'inline-block' }} />
            Compliant Link
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <span
              style={{
                width: 16,
                height: 2,
                borderTop: '2px dashed #c9372c',
                display: 'inline-block'
              }}
            />
            Conflict Alert
          </span>
        </div>
      </div>

      <div style={{ overflowX: 'auto' }}>
        <svg
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          style={{ width: '100%', minWidth: 740, height: 'auto', display: 'block' }}
        >
          {/* Column headers */}
          <text x={leftX + 4} y={16} fontSize="11" fontWeight="700" fill="#626f86">
            ACTIVE DECISIONS ({activeDecisions.length})
          </text>
          <text x={rightX + 4} y={16} fontSize="11" fontWeight="700" fill="#626f86">
            JIRA KANBAN TICKETS ({shownIssues.length})
          </text>

          {/* Edges */}
          {edges.map((e, i) => {
            const p1 = decPos[e.decId];
            const p2 = issPos[e.issueKey];
            const midX = (p1.cx + p2.cx) / 2;
            const d = `M ${p1.cx} ${p1.cy} C ${midX} ${p1.cy}, ${midX} ${p2.cy}, ${p2.cx} ${p2.cy}`;
            const active = isEdgeHighlighted(e);
            return (
              <path
                key={`${e.decId}-${e.issueKey}-${i}`}
                d={d}
                fill="none"
                stroke={e.isConflict ? '#c9372c' : '#1f845a'}
                strokeWidth={active ? (e.isConflict ? 2.4 : 1.8) : 1}
                strokeDasharray={e.isConflict ? '6 4' : undefined}
                opacity={active ? (e.isConflict ? 0.92 : 0.65) : 0.12}
                className={e.isConflict && active ? 'dg-edge-flow' : undefined}
                style={{ transition: 'opacity 0.2s ease, stroke-width 0.2s ease' }}
              />
            );
          })}

          {/* Left Decision Nodes */}
          {activeDecisions.map((dec) => {
            const pos = decPos[dec.id];
            const active = isNodeHighlighted('dec', dec.id);
            const shortTitle =
              dec.title.length > 34 ? `${dec.title.slice(0, 34)}…` : dec.title;
            return (
              <g
                key={dec.id}
                transform={`translate(${pos.x}, ${pos.y})`}
                style={{
                  cursor: 'pointer',
                  opacity: active ? 1 : 0.3,
                  transition: 'opacity 0.2s ease'
                }}
                onMouseEnter={() => setHovered({ type: 'dec', id: dec.id })}
                onMouseLeave={() => setHovered(null)}
                onClick={() => onSelectDecision && onSelectDecision(dec.id)}
              >
                <rect
                  width={nodeW}
                  height={44}
                  rx={8}
                  fill="#ffffff"
                  stroke={
                    hovered?.id === dec.id ? '#0c66e4' : 'rgba(9, 30, 66, 0.14)'
                  }
                  strokeWidth={hovered?.id === dec.id ? 1.8 : 1}
                />
                <rect
                  x={0}
                  y={6}
                  width={3.5}
                  height={32}
                  rx={2}
                  fill={catColor(dec.category)}
                />
                <text
                  x={14}
                  y={18}
                  fontSize="11"
                  fontWeight="700"
                  fill="#44546f"
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                >
                  {dec.id} · {dec.category}
                </text>
                <text x={14} y={34} fontSize="12" fontWeight="600" fill="#172b4d">
                  {shortTitle}
                </text>
                <circle cx={nodeW} cy={22} r={3.5} fill={catColor(dec.category)} />
              </g>
            );
          })}

          {/* Right Ticket Nodes */}
          {shownIssues.map((iss) => {
            const pos = issPos[iss.key];
            const active = isNodeHighlighted('iss', iss.key);
            const hasConflict = iss.conflictCount > 0;
            const shortSum =
              iss.summary.length > 34 ? `${iss.summary.slice(0, 34)}…` : iss.summary;
            return (
              <g
                key={iss.key}
                transform={`translate(${pos.x}, ${pos.y})`}
                style={{
                  cursor: 'pointer',
                  opacity: active ? 1 : 0.3,
                  transition: 'opacity 0.2s ease'
                }}
                onMouseEnter={() => setHovered({ type: 'iss', id: iss.key })}
                onMouseLeave={() => setHovered(null)}
              >
                <rect
                  width={nodeW}
                  height={44}
                  rx={8}
                  fill={hasConflict ? '#fff7f6' : '#ffffff'}
                  stroke={
                    hasConflict
                      ? 'rgba(201, 55, 44, 0.45)'
                      : hovered?.id === iss.key
                      ? '#0c66e4'
                      : 'rgba(9, 30, 66, 0.14)'
                  }
                  strokeWidth={hovered?.id === iss.key ? 1.8 : 1}
                />
                <circle
                  cx={0}
                  cy={22}
                  r={3.5}
                  fill={hasConflict ? '#c9372c' : '#1f845a'}
                />
                <text
                  x={14}
                  y={18}
                  fontSize="11"
                  fontWeight="700"
                  fill={hasConflict ? '#c9372c' : '#1f845a'}
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                >
                  {iss.key} · {hasConflict ? `${iss.conflictCount} CONFLICT` : 'COMPLIANT'}
                </text>
                <text x={14} y={34} fontSize="12" fontWeight="600" fill="#172b4d">
                  {shortSum}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
