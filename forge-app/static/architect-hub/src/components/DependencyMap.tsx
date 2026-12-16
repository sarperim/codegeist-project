import React, { useState } from 'react';
import type { HubSpecSummary, HubTicketSummary } from '../../../../src/shared/types';

interface DependencyMapProps {
  specs: HubSpecSummary[];
  tickets: HubTicketSummary[];
  selectedPageId: string | null;
  hasUnfilteredData: boolean;
  activeFilterLabel: string | null;
  onResetFilters: () => void;
  onSelectSpec: (pageId: string) => void;
  onOpenTicket: (issueKey: string) => void;
}

function formatDocType(docType: HubSpecSummary['docType']): string {
  switch (docType) {
    case 'BA_SPEC':
      return 'BA Spec';
    case 'ARCHITECTURE':
      return 'Architecture';
    case 'SECURITY':
      return 'Security';
    default:
      return 'ADR';
  }
}

function getDocTypeColor(docType: HubSpecSummary['docType']): string {
  switch (docType) {
    case 'SECURITY':
      return '#C9372C';
    case 'BA_SPEC':
      return '#6E5DC6';
    case 'ARCHITECTURE':
      return '#A54800';
    default:
      return '#0C66E4';
  }
}

export const DependencyMap: React.FC<DependencyMapProps> = ({
  specs,
  tickets,
  selectedPageId,
  hasUnfilteredData,
  activeFilterLabel,
  onResetFilters,
  onSelectSpec,
  onOpenTicket,
}) => {
  const [hovered, setHovered] = useState<{ type: 'spec' | 'ticket'; id: string } | null>(
    null
  );

  const visibleSpecs = specs.slice(0, 12);
  const visibleTickets = tickets.slice(0, 12);

  if (visibleSpecs.length === 0 || visibleTickets.length === 0) {
    if (hasUnfilteredData && activeFilterLabel) {
      return (
        <div className="sg-empty">
          <strong>{`No specs or tickets match "${activeFilterLabel}"`}</strong>
          <span>
            Adjust the filter chips above or reset filters to view the full dependency
            graph.
          </span>
          <button
            type="button"
            className="sg-btn sg-btn-primary"
            style={{ marginTop: 6 }}
            onClick={onResetFilters}
          >
            Reset Filters
          </button>
        </div>
      );
    }

    return (
      <div className="sg-empty">
        <strong>Dependency Map is waiting for governed tickets</strong>
        <span>
          Run 1-Click Full Demo Setup in Project Settings or open any Jira ticket to
          populate the live Confluence Spec ↔ Jira Ticket graph.
        </span>
      </div>
    );
  }

  const rowH = 58;
  const padY = 26;
  const maxRows = Math.max(visibleSpecs.length, visibleTickets.length);
  const svgHeight = Math.max(280, padY * 2 + maxRows * rowH);
  const svgWidth = 860;
  const leftX = 16;
  const specNodeW = 300;
  const ticketNodeW = 240;
  const rightX = svgWidth - ticketNodeW - 16;

  const specPos: Record<string, { x: number; y: number; cx: number; cy: number }> = {};
  const specOffset = ((maxRows - visibleSpecs.length) * rowH) / 2;
  visibleSpecs.forEach((spec, idx) => {
    const y = padY + specOffset + idx * rowH;
    specPos[spec.pageId] = {
      x: leftX,
      y,
      cx: leftX + specNodeW,
      cy: y + 22,
    };
  });

  const ticketPos: Record<string, { x: number; y: number; cx: number; cy: number }> = {};
  const ticketOffset = ((maxRows - visibleTickets.length) * rowH) / 2;
  visibleTickets.forEach((ticket, idx) => {
    const y = padY + ticketOffset + idx * rowH;
    ticketPos[ticket.issueKey] = {
      x: rightX,
      y,
      cx: rightX,
      cy: y + 22,
    };
  });

  interface GraphEdge {
    pageId: string;
    issueKey: string;
    kind: 'CONFLICT' | 'SHIPPED_DRIFT' | 'DRIFT' | 'VERIFIED' | 'ACTIVE';
  }

  const edges: GraphEdge[] = [];
  for (const ticket of visibleTickets) {
    const conflictSet = new Set(ticket.conflictPageIds);
    const driftSet = new Set(ticket.driftPageIds);
    for (const pageId of ticket.linkedPageIds) {
      if (!specPos[pageId] || !ticketPos[ticket.issueKey]) continue;
      const kind: GraphEdge['kind'] = conflictSet.has(pageId)
        ? 'CONFLICT'
        : driftSet.has(pageId) && ticket.hasShippedDrift
          ? 'SHIPPED_DRIFT'
          : driftSet.has(pageId)
            ? 'DRIFT'
            : ticket.complianceStatus === 'PASSED'
              ? 'VERIFIED'
              : 'ACTIVE';
      edges.push({ pageId, issueKey: ticket.issueKey, kind });
    }
  }

  const isEdgeHighlighted = (edge: GraphEdge): boolean => {
    if (hovered) {
      return hovered.type === 'spec'
        ? edge.pageId === hovered.id
        : edge.issueKey === hovered.id;
    }
    if (selectedPageId) {
      return edge.pageId === selectedPageId;
    }
    return true;
  };

  const isNodeHighlighted = (type: 'spec' | 'ticket', id: string): boolean => {
    if (hovered) {
      if (hovered.type === type && hovered.id === id) return true;
      return edges.some((e) =>
        hovered.type === 'spec'
          ? e.pageId === hovered.id && e.issueKey === id
          : e.issueKey === hovered.id && e.pageId === id
      );
    }
    if (selectedPageId) {
      if (type === 'spec') return id === selectedPageId;
      return edges.some((e) => e.pageId === selectedPageId && e.issueKey === id);
    }
    return true;
  };

  return (
    <div className="sg-svg-wrap">
      <svg
        viewBox={`0 0 ${svgWidth} ${svgHeight}`}
        style={{ width: '100%', minWidth: 660, height: 'auto', display: 'block' }}
      >
        <text
          x={leftX}
          y={16}
          fontSize="11"
          fontWeight="700"
          fill="var(--ds-text-subtle, #44546F)"
        >
          CONFLUENCE SPECS ({visibleSpecs.length})
        </text>
        <text
          x={rightX}
          y={16}
          fontSize="11"
          fontWeight="700"
          fill="var(--ds-text-subtle, #44546F)"
        >
          JIRA TICKETS ({visibleTickets.length})
        </text>

        {edges.map((edge, idx) => {
          const from = specPos[edge.pageId];
          const to = ticketPos[edge.issueKey];
          const midX = (from.cx + to.cx) / 2;
          const path = `M ${from.cx} ${from.cy} C ${midX} ${from.cy}, ${midX} ${to.cy}, ${to.cx} ${to.cy}`;
          const highlighted = isEdgeHighlighted(edge);
          const stroke =
            edge.kind === 'CONFLICT'
              ? '#C9372C'
              : edge.kind === 'SHIPPED_DRIFT'
                ? '#DE350B'
                : edge.kind === 'DRIFT'
                  ? '#E2B203'
                  : edge.kind === 'VERIFIED'
                    ? '#1F845A'
                    : '#0C66E4';

          return (
            <path
              key={`${edge.pageId}-${edge.issueKey}-${idx}`}
              d={path}
              fill="none"
              stroke={stroke}
              strokeWidth={
                edge.kind === 'CONFLICT' || edge.kind === 'SHIPPED_DRIFT' ? 2.5 : 1.75
              }
              strokeDasharray={
                edge.kind === 'SHIPPED_DRIFT'
                  ? '6 3'
                  : edge.kind === 'DRIFT'
                    ? '5 4'
                    : undefined
              }
              opacity={highlighted ? 0.9 : 0.14}
            />
          );
        })}

        {visibleSpecs.map((spec) => {
          const pos = specPos[spec.pageId];
          const active = isNodeHighlighted('spec', spec.pageId);
          const selected = selectedPageId === spec.pageId;
          const color = getDocTypeColor(spec.docType);
          const label =
            spec.title.length > 34 ? `${spec.title.slice(0, 31)}...` : spec.title;

          return (
            <g
              key={spec.pageId}
              style={{ cursor: 'pointer' }}
              opacity={active ? 1 : 0.3}
              onMouseEnter={() => setHovered({ type: 'spec', id: spec.pageId })}
              onMouseLeave={() => setHovered(null)}
              onClick={() => onSelectSpec(spec.pageId)}
            >
              <rect
                x={pos.x}
                y={pos.y}
                width={specNodeW}
                height={44}
                rx={6}
                fill="var(--ds-surface, #FFFFFF)"
                stroke={
                  selected
                    ? '#0C66E4'
                    : spec.conflictTicketKeys.length > 0
                      ? '#C9372C'
                      : 'var(--ds-border, #091E4224)'
                }
                strokeWidth={selected || spec.conflictTicketKeys.length > 0 ? 2 : 1}
              />
              <rect
                x={pos.x}
                y={pos.y}
                width={5}
                height={44}
                rx={3}
                fill={color}
              />
              <text
                x={pos.x + 14}
                y={pos.y + 18}
                fontSize="12"
                fontWeight="600"
                fill="var(--ds-text, #172B4D)"
              >
                {label}
              </text>
              <text
                x={pos.x + 14}
                y={pos.y + 34}
                fontSize="10.5"
                fill="var(--ds-text-subtle, #44546F)"
              >
                {`${formatDocType(spec.docType)} · ${spec.affectedTicketKeys.length} ticket(s) · Blast ${spec.blastRadiusScore}`}
              </text>
            </g>
          );
        })}

        {visibleTickets.map((ticket) => {
          const pos = ticketPos[ticket.issueKey];
          const active = isNodeHighlighted('ticket', ticket.issueKey);
          const badgeColor =
            ticket.activeConflictCount > 0
              ? '#C9372C'
              : ticket.hasShippedDrift
                ? '#DE350B'
                : ticket.driftCount > 0
                  ? '#E2B203'
                  : ticket.complianceStatus === 'PASSED'
                    ? '#1F845A'
                    : '#0C66E4';
          const statusText =
            ticket.activeConflictCount > 0
              ? `${ticket.activeConflictCount} Conflict`
              : ticket.hasShippedDrift
                ? 'Shipped Drift'
                : ticket.driftCount > 0
                  ? `${ticket.driftCount} Drift`
                  : ticket.complianceStatus === 'PASSED'
                    ? 'Agent Verified'
                    : `${ticket.linkedSpecCount} Spec(s)`;

          return (
            <g
              key={ticket.issueKey}
              style={{ cursor: 'pointer' }}
              opacity={active ? 1 : 0.3}
              onMouseEnter={() => setHovered({ type: 'ticket', id: ticket.issueKey })}
              onMouseLeave={() => setHovered(null)}
              onClick={() => onOpenTicket(ticket.issueKey)}
            >
              <rect
                x={pos.x}
                y={pos.y}
                width={ticketNodeW}
                height={44}
                rx={6}
                fill="var(--ds-surface, #FFFFFF)"
                stroke={
                  ticket.activeConflictCount > 0
                    ? '#C9372C'
                    : ticket.hasShippedDrift
                      ? '#DE350B'
                      : 'var(--ds-border, #091E4224)'
                }
                strokeWidth={
                  ticket.activeConflictCount > 0 || ticket.hasShippedDrift ? 1.75 : 1
                }
              />
              <circle cx={pos.x + 16} cy={pos.y + 22} r={5} fill={badgeColor} />
              <text
                x={pos.x + 28}
                y={pos.y + 19}
                fontSize="12.5"
                fontWeight="700"
                fill="var(--ds-link, #0C66E4)"
              >
                {ticket.issueKey}
              </text>
              <text
                x={pos.x + 28}
                y={pos.y + 34}
                fontSize="10.5"
                fill="var(--ds-text-subtle, #44546F)"
              >
                {`${statusText} · ${ticket.waivedRuleCount} waived`}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};
