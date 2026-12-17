import { describe, expect, it } from 'vitest';
import { demoOverview, largeOverview } from '../../dev/fixtures';
import { buildQueue, expiredWaiverPageIds, listSummary, specLevel, summarize, ticketLevel } from '../health';
import { LANE, lanesFor, layoutGraph, rulesOf, type GraphInput } from '../graph';

function input(overrides: Partial<GraphInput> = {}): GraphInput {
  return {
    specs: demoOverview.specs,
    tickets: demoOverview.tickets,
    expiredWaiverPageIds: expiredWaiverPageIds(demoOverview),
    focus: null,
    ruleId: null,
    problemsOnly: false,
    docType: 'ALL',
    expanded: { specs: false, rules: false, tickets: false },
    ...overrides,
  };
}

describe('health levels', () => {
  it('marks conflicts and shipped drift as blocking, drift and expired waivers as review', () => {
    const byKey = new Map(demoOverview.tickets.map((t) => [t.issueKey, ticketLevel(t)]));
    expect(byKey.get('OTO-2')).toBe('block');
    expect(byKey.get('OTO-9')).toBe('block');
    expect(byKey.get('OTO-6')).toBe('warn');
    expect(byKey.get('OTO-3')).toBe('warn');
    expect(byKey.get('OTO-4')).toBe('ok');
  });

  it('marks a spec with an expired waiver as review', () => {
    const expired = expiredWaiverPageIds(demoOverview);
    const adr005 = demoOverview.specs.find((s) => s.pageId === '1005')!;
    expect(specLevel(adr005, expired)).toBe('ok');
    expect(specLevel(adr005, new Set(['1005']))).toBe('warn');
  });
});

describe('buildQueue', () => {
  const queue = buildQueue(demoOverview);

  it('merges every triage source into one list, blocking first', () => {
    expect(queue.map((q) => `${q.kind}:${q.issueKey}`)).toEqual([
      'CONFLICT:OTO-2',
      'SHIPPED_DRIFT:OTO-9',
      'EXPIRED_WAIVER:OTO-6',
      'DRIFT:OTO-3',
      'UNCOVERED_RISK:OTO-12',
    ]);
  });

  it('keeps the RPC arguments each action needs', () => {
    const shipped = queue.find((q) => q.kind === 'SHIPPED_DRIFT')!;
    expect(shipped.action).toEqual({
      type: 'CREATE_REMEDIATION',
      label: 'Create remediation ticket',
      issueKey: 'OTO-9',
      pageId: '2004',
    });
    const conflict = queue.find((q) => q.kind === 'CONFLICT')!;
    expect(conflict.action.type).toBe('ASK_ROVO');
  });

  it('does not list a shipped-drift ticket twice as plain drift', () => {
    expect(queue.filter((q) => q.issueKey === 'OTO-9')).toHaveLength(1);
  });

  it('uses the rule-level diff for drift items', () => {
    const drift = queue.find((q) => q.kind === 'DRIFT')!;
    expect(drift.lines).toEqual([
      { mark: '+ MUST NOT', text: 'run raw SQL outside a repository module', tone: 'add' },
    ]);
  });

  it('summarizes blocking and review counts', () => {
    expect(summarize(queue, demoOverview)).toEqual({ blocking: 2, review: 3, healthyTickets: 5 });
  });
});

describe('layoutGraph', () => {
  it('keeps the rules lane closed until something is focused', () => {
    const g = layoutGraph(input());
    expect(g.rulesOpen).toBe(false);
    expect(g.rules).toHaveLength(0);
    expect(g.edges.every((e) => e.id.startsWith('st:'))).toBe(true);
  });

  it('opens the rules of the focused ticket and colors the conflict path', () => {
    const g = layoutGraph(input({ focus: { kind: 'ticket', id: 'OTO-2' } }));
    expect(g.rulesOpen).toBe(true);
    const pageIds = new Set(g.rules.map((r) => r.pageId));
    expect([...pageIds].sort()).toEqual(['1003', '1006']);
    expect(g.edges.some((e) => e.id.startsWith('st:'))).toBe(false);
    const ruleEdges = g.edges.filter((e) => e.id.startsWith('rt:'));
    expect(ruleEdges.length).toBeGreaterThan(0);
    expect(ruleEdges.every((e) => e.tone === 'block')).toBe(true);
    expect(g.tickets.find((t) => t.id === 'OTO-4')?.dim).toBe(true);
  });

  it('flags rules added by the latest spec version', () => {
    const ba004 = demoOverview.specs.find((s) => s.pageId === '2004')!;
    expect(rulesOf(ba004).filter((r) => r.isNew).map((r) => r.text)).toEqual([
      'retain cancellation audit entries for 400 days',
    ]);
  });

  it('hides healthy nodes when showing problems only', () => {
    const g = layoutGraph(input({ problemsOnly: true }));
    expect(g.tickets.every((t) => t.level !== 'ok')).toBe(true);
    expect(g.specs.every((s) => s.level !== 'ok')).toBe(true);
  });

  it('caps large lanes and reports how many are hidden', () => {
    const big = largeOverview(40, 300);
    const g = layoutGraph(input({ specs: big.specs, tickets: big.tickets }));
    expect(g.specs).toHaveLength(LANE.cap.specs);
    expect(g.tickets).toHaveLength(LANE.cap.tickets);
    const ticketStub = g.stubs.find((s) => s.lane === 'tickets')!;
    expect(ticketStub.hidden).toBe(300 - LANE.cap.tickets);
  });

  it('always shows the focused node even past the cap', () => {
    const big = largeOverview(40, 300);
    const g = layoutGraph(
      input({ specs: big.specs, tickets: big.tickets, focus: { kind: 'ticket', id: 'BIG-299' } })
    );
    expect(g.tickets.some((t) => t.id === 'BIG-299' && t.selected)).toBe(true);
  });

  it('shows every node when a lane is expanded', () => {
    const big = largeOverview(40, 300);
    const g = layoutGraph(
      input({ specs: big.specs, tickets: big.tickets, expanded: { specs: true, rules: false, tickets: true } })
    );
    expect(g.tickets).toHaveLength(300);
    expect(g.specs).toHaveLength(40);
  });
});

describe('fitting real Jira widths', () => {
  it('keeps every lane inside a narrow canvas', () => {
    const geo = lanesFor(800);
    expect(geo.tickets.x + geo.tickets.w).toBeLessThanOrEqual(800);
    expect(geo.specs.x + geo.specs.w).toBeLessThan(geo.rules.x);
    expect(geo.rules.x + geo.rules.w).toBeLessThan(geo.tickets.x);
  });

  it('places nodes on the measured lanes', () => {
    const g = layoutGraph(input({ width: 820 }));
    expect(g.width).toBe(820);
    expect(Math.max(...g.tickets.map((t) => t.x + t.w))).toBeLessThanOrEqual(820);
  });

  it('summarizes long spec lists', () => {
    expect(listSummary(['ADR-1', 'ADR-2'])).toBe('ADR-1, ADR-2');
    expect(listSummary(['ADR-1', 'ADR-2', 'ADR-3', 'ADR-4', 'ADR-1'])).toBe('ADR-1, ADR-2 +2');
  });
});
