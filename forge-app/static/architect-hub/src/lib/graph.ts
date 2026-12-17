import type { DocType, HubSpecSummary, HubTicketSummary } from '../../../../src/shared/types';
import { type Level, specLevel, specTag, ticketLevel, ticketTag } from './health';

export interface Focus {
  kind: 'spec' | 'ticket';
  id: string;
}

export interface GraphInput {
  specs: HubSpecSummary[];
  tickets: HubTicketSummary[];
  expiredWaiverPageIds: Set<string>;
  focus: Focus | null;
  ruleId: string | null;
  problemsOnly: boolean;
  docType: 'ALL' | DocType;
  expanded: { specs: boolean; rules: boolean; tickets: boolean };
  /** Available canvas width in px; lanes stretch to fit it. */
  width?: number;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SpecNode extends Box {
  id: string;
  spec: HubSpecSummary;
  level: Level;
  tag: string;
  dim: boolean;
  selected: boolean;
}

export interface RuleNode extends Box {
  id: string;
  pageId: string;
  ruleType: 'MUST' | 'MUST NOT';
  text: string;
  isNew: boolean;
  level: Level;
  dim: boolean;
  selected: boolean;
}

export interface TicketNode extends Box {
  id: string;
  ticket: HubTicketSummary;
  level: Level;
  tag: string;
  dim: boolean;
  selected: boolean;
}

export interface Stub extends Box {
  lane: 'specs' | 'rules' | 'tickets';
  hidden: number;
  expanded: boolean;
}

export type EdgeTone = 'block' | 'warn' | 'link' | 'focus';

export interface Edge {
  id: string;
  d: string;
  tone: EdgeTone;
  faded: boolean;
  dashed: boolean;
  /** Ids of the two nodes this edge joins, used for hover highlighting. */
  ends: [string, string];
}

export interface GraphLayout {
  width: number;
  height: number;
  rulesOpen: boolean;
  lanes: LaneGeometry;
  specs: SpecNode[];
  rules: RuleNode[];
  tickets: TicketNode[];
  stubs: Stub[];
  edges: Edge[];
  totals: { specs: number; rules: number; tickets: number };
}

export const LANE = {
  top: 92,
  specs: { h: 54, step: 66 },
  rules: { h: 34, step: 44 },
  tickets: { h: 46, step: 58 },
  minWidth: 760,
  maxWidth: 1180,
  cap: { specs: 12, rules: 14, tickets: 14 },
} as const;

export interface LaneGeometry {
  width: number;
  specs: { x: number; w: number };
  rules: { x: number; w: number };
  tickets: { x: number; w: number };
}

/** Three lanes that stretch with the canvas: specs left, tickets right, rules centered between. */
export function lanesFor(available: number = LANE.maxWidth): LaneGeometry {
  const width = Math.round(Math.min(LANE.maxWidth, Math.max(LANE.minWidth, available)));
  const pad = 28;
  const side = Math.round(Math.min(270, (width - pad * 2) * 0.27));
  const rule = Math.round(Math.min(300, (width - pad * 2) * 0.26));
  return {
    width,
    specs: { x: pad, w: side },
    rules: { x: Math.round((width - rule) / 2), w: rule },
    tickets: { x: width - pad - side, w: side },
  };
}

const LEVEL_RANK: Record<Level, number> = { block: 0, warn: 1, ok: 2 };

function issueNumber(key: string): number {
  const n = Number(key.split('-')[1]);
  return Number.isFinite(n) ? n : 0;
}

export interface RuleRef {
  id: string;
  pageId: string;
  ruleType: 'MUST' | 'MUST NOT';
  text: string;
  isNew: boolean;
}

export function rulesOf(spec: HubSpecSummary): RuleRef[] {
  const diff = spec.latestDriftDiff;
  const addedMust = new Set(diff?.addedMust ?? []);
  const addedMustNot = new Set(diff?.addedMustNot ?? []);
  return [
    ...spec.mustRules.map((text, i) => ({
      id: `${spec.pageId}#m${i}`,
      pageId: spec.pageId,
      ruleType: 'MUST' as const,
      text,
      isNew: addedMust.has(text),
    })),
    ...spec.mustNotRules.map((text, i) => ({
      id: `${spec.pageId}#n${i}`,
      pageId: spec.pageId,
      ruleType: 'MUST NOT' as const,
      text,
      isNew: addedMustNot.has(text),
    })),
  ];
}

function curve(x1: number, y1: number, x2: number, y2: number): string {
  const m = (x1 + x2) / 2;
  return `M${x1} ${y1} C${m} ${y1} ${m} ${y2} ${x2} ${y2}`;
}

function capList<T extends { id: string }>(
  sorted: T[],
  cap: number,
  expanded: boolean,
  keep: Set<string>
): { visible: T[]; hidden: number } {
  if (expanded || sorted.length <= cap) return { visible: sorted, hidden: 0 };
  const visible = sorted.filter((n, i) => i < cap || keep.has(n.id));
  return { visible, hidden: sorted.length - visible.length };
}

export function layoutGraph(input: GraphInput): GraphLayout {
  const { focus, ruleId, problemsOnly, docType, expanded, expiredWaiverPageIds } = input;
  const geo = lanesFor(input.width);

  const specPool = input.specs.filter((s) => docType === 'ALL' || s.docType === docType);
  const specIds = new Set(specPool.map((s) => s.pageId));
  const ticketPool = input.tickets.filter(
    (t) => docType === 'ALL' || t.linkedPageIds.some((id) => specIds.has(id))
  );

  const hotSpecs = new Set<string>();
  const hotTickets = new Set<string>();
  if (focus?.kind === 'spec') {
    hotSpecs.add(focus.id);
    for (const t of ticketPool) if (t.linkedPageIds.includes(focus.id)) hotTickets.add(t.issueKey);
  } else if (focus?.kind === 'ticket') {
    hotTickets.add(focus.id);
    const t = ticketPool.find((x) => x.issueKey === focus.id);
    for (const id of t?.linkedPageIds ?? []) hotSpecs.add(id);
  }

  const specRows = specPool
    .map((s) => ({
      id: s.pageId,
      spec: s,
      level: specLevel(s, expiredWaiverPageIds),
      tag: specTag(s, expiredWaiverPageIds),
    }))
    .filter((s) => focus || !problemsOnly || s.level !== 'ok')
    .sort(
      (a, b) =>
        (focus ? Number(!hotSpecs.has(a.id)) - Number(!hotSpecs.has(b.id)) : 0) ||
        LEVEL_RANK[a.level] - LEVEL_RANK[b.level] ||
        b.spec.blastRadiusScore - a.spec.blastRadiusScore ||
        a.spec.title.localeCompare(b.spec.title)
    );

  const ticketRows = ticketPool
    .map((t) => ({ id: t.issueKey, ticket: t, level: ticketLevel(t), tag: ticketTag(t) }))
    .filter((t) => focus || !problemsOnly || t.level !== 'ok')
    .sort(
      (a, b) =>
        (focus ? Number(!hotTickets.has(a.id)) - Number(!hotTickets.has(b.id)) : 0) ||
        LEVEL_RANK[a.level] - LEVEL_RANK[b.level] ||
        issueNumber(a.id) - issueNumber(b.id)
    );

  const specCap = capList(specRows, LANE.cap.specs, expanded.specs, hotSpecs);
  const ticketCap = capList(ticketRows, LANE.cap.tickets, expanded.tickets, hotTickets);

  const ruleRows: Array<RuleRef & { level: Level }> = [];
  if (focus) {
    for (const s of specCap.visible) {
      if (!hotSpecs.has(s.id)) continue;
      for (const r of rulesOf(s.spec)) {
        // Conflicts are detected per spec, not per rule, so only rules added by a
        // spec change carry a level of their own; the conflict shows on the edges.
        const shipped = s.spec.shippedDriftTicketKeys.length > 0;
        const level: Level = r.isNew && shipped ? 'block' : r.isNew ? 'warn' : 'ok';
        ruleRows.push({ ...r, level });
      }
    }
  }
  const ruleKeep = new Set(ruleId ? [ruleId] : []);
  const ruleCap = capList(ruleRows, LANE.cap.rules, expanded.rules, ruleKeep);
  const rulesOpen = Boolean(focus);

  const dimSpec = (id: string) => Boolean(focus) && !hotSpecs.has(id);
  const dimTicket = (id: string) => Boolean(focus) && !hotTickets.has(id);

  const specs: SpecNode[] = specCap.visible.map((s, i) => ({
    ...s,
    x: geo.specs.x,
    y: LANE.top + i * LANE.specs.step,
    w: geo.specs.w,
    h: LANE.specs.h,
    dim: dimSpec(s.id),
    selected: focus?.kind === 'spec' && focus.id === s.id,
  }));
  const tickets: TicketNode[] = ticketCap.visible.map((t, i) => ({
    ...t,
    x: geo.tickets.x,
    y: LANE.top + i * LANE.tickets.step,
    w: geo.tickets.w,
    h: LANE.tickets.h,
    dim: dimTicket(t.id),
    selected: focus?.kind === 'ticket' && focus.id === t.id,
  }));
  const rules: RuleNode[] = ruleCap.visible.map((r, i) => ({
    ...r,
    x: geo.rules.x,
    y: LANE.top + i * LANE.rules.step,
    w: geo.rules.w,
    h: LANE.rules.h,
    dim: Boolean(ruleId) && ruleId !== r.id,
    selected: ruleId === r.id,
  }));

  const stubs: Stub[] = [];
  const pushStub = (lane: Stub['lane'], hidden: number, count: number, isExpanded: boolean) => {
    if (hidden === 0 && !isExpanded) return;
    stubs.push({
      lane,
      hidden,
      expanded: isExpanded,
      x: geo[lane].x,
      y: LANE.top + count * LANE[lane].step,
      w: geo[lane].w,
      h: 30,
    });
  };
  pushStub('specs', specCap.hidden, specs.length, expanded.specs && specRows.length > LANE.cap.specs);
  pushStub('tickets', ticketCap.hidden, tickets.length, expanded.tickets && ticketRows.length > LANE.cap.tickets);
  if (rulesOpen) {
    pushStub('rules', ruleCap.hidden, rules.length, expanded.rules && ruleRows.length > LANE.cap.rules);
  }

  const specPos = new Map(specs.map((s) => [s.id, s]));
  const ticketPos = new Map(tickets.map((t) => [t.id, t]));
  const edges: Edge[] = [];

  // With the rules lane open, spec-to-rule-to-ticket edges replace the direct ones,
  // which would otherwise cut straight through the rules lane.
  for (const t of rulesOpen ? [] : tickets) {
    const conflict = new Set(t.ticket.conflictPageIds);
    const drift = new Set(t.ticket.driftPageIds);
    for (const pageId of t.ticket.linkedPageIds) {
      const s = specPos.get(pageId);
      if (!s) continue;
      const tone: EdgeTone = conflict.has(pageId)
        ? 'block'
        : drift.has(pageId) && t.ticket.hasShippedDrift
          ? 'block'
          : drift.has(pageId)
            ? 'warn'
            : 'link';
      const lifecycle = s.spec.lifecycleStatus;
      edges.push({
        id: `st:${pageId}:${t.id}`,
        d: curve(s.x + s.w, s.y + s.h / 2, t.x, t.y + t.h / 2),
        tone,
        faded: false,
        dashed: lifecycle === 'SUPERSEDED' || lifecycle === 'DEPRECATED',
        ends: [pageId, t.id],
      });
    }
  }

  if (rulesOpen) {
    for (const r of rules) {
      const s = specPos.get(r.pageId);
      if (!s) continue;
      edges.push({
        id: `sr:${r.id}`,
        d: curve(s.x + s.w, s.y + s.h / 2, r.x, r.y + r.h / 2),
        tone: 'focus',
        faded: Boolean(ruleId) && ruleId !== r.id,
        dashed: false,
        ends: [r.pageId, r.id],
      });
      for (const t of tickets) {
        if (!hotTickets.has(t.id) || !t.ticket.linkedPageIds.includes(r.pageId)) continue;
        const tone: EdgeTone = t.ticket.conflictPageIds.includes(r.pageId)
          ? 'block'
          : r.isNew && t.ticket.driftPageIds.includes(r.pageId)
            ? t.ticket.hasShippedDrift
              ? 'block'
              : 'warn'
            : 'focus';
        edges.push({
          id: `rt:${r.id}:${t.id}`,
          d: curve(r.x + r.w, r.y + r.h / 2, t.x, t.y + t.h / 2),
          tone,
          faded: Boolean(ruleId) && ruleId !== r.id,
          dashed: false,
          ends: [r.id, t.id],
        });
      }
    }
  }

  const EDGE_ORDER: Record<EdgeTone, number> = { link: 0, focus: 1, warn: 2, block: 3 };
  edges.sort((a, b) => EDGE_ORDER[a.tone] - EDGE_ORDER[b.tone]);

  const bottoms = [
    ...specs.map((n) => n.y + n.h),
    ...tickets.map((n) => n.y + n.h),
    ...rules.map((n) => n.y + n.h),
    ...stubs.map((n) => n.y + n.h),
    LANE.top + 120,
  ];

  return {
    width: geo.width,
    height: Math.max(...bottoms) + 32,
    rulesOpen,
    lanes: geo,
    specs,
    rules,
    tickets,
    stubs,
    edges,
    totals: { specs: specRows.length, rules: ruleRows.length, tickets: ticketRows.length },
  };
}
