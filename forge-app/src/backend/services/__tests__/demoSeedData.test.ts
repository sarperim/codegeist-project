import { describe, expect, it } from 'vitest';
import { computeSpecDriftDiff } from '../../../shared/rules';
import type { ConfluenceCandidate, JiraIssueData } from '../../../shared/types';
import { detectConflicts } from '../conflictService';
import { stripConfluenceHtml } from '../confluenceService';
import { DEMO_SEED_PAGES, DEMO_SEED_TICKETS } from '../demoSeedData';
import { extractRules, scoreCandidates } from '../scoringService';

function stripHtml(html: string): string {
  return html
    .replace(/<\/(p|li|h[1-6]|div|tr)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s+/g, '\n')
    .trim();
}

function buildCandidates(): ConfluenceCandidate[] {
  return DEMO_SEED_PAGES.map((page, idx) => ({
    pageId: String(1000 + idx),
    title: page.title,
    spaceKey: 'ENG',
    url: `https://example.atlassian.net/wiki/spaces/ENG/pages/${1000 + idx}`,
    labels: page.labels,
    plainText: stripHtml(page.storageHtml),
    pageVersion: 1,
  }));
}

function toIssue(index: number): JiraIssueData {
  const ticket = DEMO_SEED_TICKETS[index];
  return {
    issueKey: `PROJ-${index + 1}`,
    projectKey: 'PROJ',
    summary: ticket.summary,
    descriptionText: ticket.descriptionMarkdown,
    labels: ticket.labels,
    components: [],
  };
}

describe('DEMO_SEED_TICKETS end-to-end scoring & conflict scenarios', () => {
  const candidates = buildCandidates();

  it('Ticket 1 links BA-004, ADR-003, and ADR-002 with zero HIGH conflicts', () => {
    const scored = scoreCandidates(toIssue(0), candidates, 45);
    const titles = scored.map((d) => d.title);

    expect(titles.some((t) => t.startsWith('BA-004:'))).toBe(true);
    expect(titles.some((t) => t.startsWith('ADR-003:'))).toBe(true);
    expect(titles.some((t) => t.startsWith('ADR-002:'))).toBe(true);

    const conflicts = detectConflicts(scored);
    expect(conflicts.filter((c) => c.severity === 'HIGH')).toHaveLength(0);
  });

  it('Ticket 2 links ADR-003 and ADR-006 and triggers a HIGH heuristic conflict with rule keys', () => {
    const scored = scoreCandidates(toIssue(1), candidates, 45);
    const adr003 = scored.find((d) => d.title.startsWith('ADR-003:'));
    const adr006 = scored.find((d) => d.title.startsWith('ADR-006:'));

    expect(adr003).toBeDefined();
    expect(adr006).toBeDefined();

    const conflicts = detectConflicts(scored);
    const high = conflicts.filter((c) => c.severity === 'HIGH' && c.detectedBy === 'HEURISTIC');
    expect(high.length).toBeGreaterThanOrEqual(1);
    expect(high[0].conflictingRuleKeys?.[adr003!.pageId]?.length).toBeGreaterThan(0);
    expect(high[0].conflictingRuleKeys?.[adr006!.pageId]?.length).toBeGreaterThan(0);
  });

  it('Ticket 3 links superseded ADR-001 and active ADR-002 and triggers a MEDIUM lifecycle warning', () => {
    const scored = scoreCandidates(toIssue(2), candidates, 45);
    const adr001 = scored.find((d) => d.title.startsWith('ADR-001:'));
    const adr002 = scored.find((d) => d.title.startsWith('ADR-002:'));

    expect(adr001).toBeDefined();
    expect(adr001?.lifecycleStatus).toBe('SUPERSEDED');
    expect(adr002).toBeDefined();

    const conflicts = detectConflicts(scored);
    const lifecycleAlert = conflicts.find(
      (c) => c.severity === 'MEDIUM' && c.pageIds.includes(adr001!.pageId)
    );
    expect(lifecycleAlert).toBeDefined();
    expect(lifecycleAlert?.recommendation).toContain('ADR-002');
  });

  it('Ticket 4 links ADR-005 (RFC 7807) with zero HIGH conflicts', () => {
    const scored = scoreCandidates(toIssue(3), candidates, 45);
    expect(scored.some((d) => d.title.startsWith('ADR-005:'))).toBe(true);
    expect(detectConflicts(scored).filter((c) => c.severity === 'HIGH')).toHaveLength(0);
  });

  it('Ticket 5 links ADR-006 (GraphQL) and ADR-005 (RFC 7807) with zero HIGH conflicts', () => {
    const scored = scoreCandidates(toIssue(4), candidates, 45);
    const titles = scored.map((d) => d.title);
    expect(titles.some((t) => t.startsWith('ADR-006:'))).toBe(true);
    expect(titles.some((t) => t.startsWith('ADR-005:'))).toBe(true);
    expect(detectConflicts(scored).filter((c) => c.severity === 'HIGH')).toHaveLength(0);
  });

  it('Ticket 6 links ADR-003 (Webhook) and ADR-005 (RFC 7807) with zero HIGH conflicts', () => {
    const scored = scoreCandidates(toIssue(5), candidates, 45);
    const titles = scored.map((d) => d.title);
    expect(titles.some((t) => t.startsWith('ADR-003:'))).toBe(true);
    expect(titles.some((t) => t.startsWith('ADR-005:'))).toBe(true);
    expect(detectConflicts(scored).filter((c) => c.severity === 'HIGH')).toHaveLength(0);
  });

  it('Ticket 7 links BA-004 (PII Audit) and ADR-002 (Drizzle) with zero HIGH conflicts', () => {
    const scored = scoreCandidates(toIssue(6), candidates, 45);
    const titles = scored.map((d) => d.title);
    expect(titles.some((t) => t.startsWith('BA-004:'))).toBe(true);
    expect(titles.some((t) => t.startsWith('ADR-002:'))).toBe(true);
    expect(detectConflicts(scored).filter((c) => c.severity === 'HIGH')).toHaveLength(0);
  });

  it('Ticket 8 (Spec Drift) links ADR-005 with zero HIGH conflicts and v1 -> v2 diff adds correlationId rule', () => {
    const scored = scoreCandidates(toIssue(7), candidates, 45);
    expect(scored.some((d) => d.title.startsWith('ADR-005:'))).toBe(true);
    expect(detectConflicts(scored).filter((c) => c.severity === 'HIGH')).toHaveLength(0);
    expect(DEMO_SEED_TICKETS[7].demoPreset).toEqual({
      kind: 'SPEC_DRIFT',
      targetSpecPrefix: 'ADR-005:',
    });

    const adr005 = DEMO_SEED_PAGES.find((p) => p.title.startsWith('ADR-005:'))!;
    const v1 = extractRules(stripConfluenceHtml(adr005.storageHtml), adr005.title);
    const v2 = extractRules(stripConfluenceHtml(adr005.v2StorageHtml!), adr005.title);
    const diff = computeSpecDriftDiff(
      { mustRules: v1.mustRules, mustNotRules: v1.mustNotRules, pageVersion: 1 },
      { mustRules: v2.mustRules, mustNotRules: v2.mustNotRules },
      2
    );
    expect(diff.addedMust.some((r) => r.includes('correlationId'))).toBe(true);
  });

  it('Ticket 9 (Shipped Feature Drift) links BA-004 and ADR-002 with zero HIGH conflicts and v1 -> v2 diff adds email rule', () => {
    const scored = scoreCandidates(toIssue(8), candidates, 45);
    const titles = scored.map((d) => d.title);
    expect(titles.some((t) => t.startsWith('BA-004:'))).toBe(true);
    expect(titles.some((t) => t.startsWith('ADR-002:'))).toBe(true);
    expect(detectConflicts(scored).filter((c) => c.severity === 'HIGH')).toHaveLength(0);
    expect(DEMO_SEED_TICKETS[8].demoPreset).toEqual({
      kind: 'SHIPPED_DRIFT',
      targetSpecPrefix: 'BA-004:',
    });

    const ba004 = DEMO_SEED_PAGES.find((p) => p.title.startsWith('BA-004:'))!;
    const v1 = extractRules(stripConfluenceHtml(ba004.storageHtml), ba004.title);
    const v2 = extractRules(stripConfluenceHtml(ba004.v2StorageHtml!), ba004.title);
    const diff = computeSpecDriftDiff(
      { mustRules: v1.mustRules, mustNotRules: v1.mustNotRules, pageVersion: 1 },
      { mustRules: v2.mustRules, mustNotRules: v2.mustNotRules },
      2
    );
    expect(diff.addedMust.some((r) => r.includes('cancellation confirmation email'))).toBe(
      true
    );
  });

  it('Ticket 10 (Spec Drift #2) links BA-004 with zero HIGH conflicts', () => {
    const scored = scoreCandidates(toIssue(9), candidates, 45);
    expect(scored.some((d) => d.title.startsWith('BA-004:'))).toBe(true);
    expect(detectConflicts(scored).filter((c) => c.severity === 'HIGH')).toHaveLength(0);
    expect(DEMO_SEED_TICKETS[9].demoPreset).toEqual({
      kind: 'SPEC_DRIFT',
      targetSpecPrefix: 'BA-004:',
    });
  });

  it('Ticket 11 (Shipped Feature Drift #2) links ADR-005 with zero HIGH conflicts', () => {
    const scored = scoreCandidates(toIssue(10), candidates, 45);
    expect(scored.some((d) => d.title.startsWith('ADR-005:'))).toBe(true);
    expect(detectConflicts(scored).filter((c) => c.severity === 'HIGH')).toHaveLength(0);
    expect(DEMO_SEED_TICKETS[10].demoPreset).toEqual({
      kind: 'SHIPPED_DRIFT',
      targetSpecPrefix: 'ADR-005:',
    });
  });

  it('Tickets 12 & 13 (Expired Waivers & Hotspot) link ADR-002 with zero HIGH conflicts', () => {
    const scored12 = scoreCandidates(toIssue(11), candidates, 45);
    const scored13 = scoreCandidates(toIssue(12), candidates, 45);
    expect(scored12.some((d) => d.title.startsWith('ADR-002:'))).toBe(true);
    expect(scored13.some((d) => d.title.startsWith('ADR-002:'))).toBe(true);
    expect(detectConflicts(scored12).filter((c) => c.severity === 'HIGH')).toHaveLength(0);
    expect(detectConflicts(scored13).filter((c) => c.severity === 'HIGH')).toHaveLength(0);
    expect(DEMO_SEED_TICKETS[11].demoPreset?.kind).toBe('EXPIRED_WAIVER');
    expect(DEMO_SEED_TICKETS[12].demoPreset?.kind).toBe('EXPIRED_WAIVER');
    expect(DEMO_SEED_TICKETS[11].demoPreset?.targetSpecPrefix).toBe('ADR-002:');
    expect(DEMO_SEED_TICKETS[12].demoPreset?.targetSpecPrefix).toBe('ADR-002:');
  });
});
