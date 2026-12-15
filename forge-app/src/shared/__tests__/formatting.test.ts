import { describe, expect, it } from 'vitest';
import { formatAgentContextMarkdown, markdownToAdf } from '../formatting';
import type { IssueSpecState } from '../types';

function buildBaseState(): IssueSpecState {
  return {
    issueKey: 'PROJ-12',
    projectKey: 'PROJ',
    docs: [
      {
        pageId: '12345678',
        title: 'ADR-002: Database Access via Drizzle ORM',
        spaceKey: 'ENG',
        url: 'https://example.atlassian.net/wiki/spaces/ENG/pages/12345678',
        docType: 'ADR',
        lifecycleStatus: 'ACTIVE',
        confidence: 96,
        source: 'AUTO_CQL',
        rationale: 'Mandates Drizzle ORM repositories for all SQL queries.',
        mustRules: ['Use Drizzle ORM repositories in src/db/repositories/ for all SQL queries.'],
        mustNotRules: ['Import Prisma Client or write raw interpolated SQL.'],
        verificationChecks: [
          'MUST: Use Drizzle ORM repositories in src/db/repositories/ for all SQL queries.',
          'MUST NOT: Import Prisma Client or write raw interpolated SQL.',
        ],
      },
      {
        pageId: '12345601',
        title: 'ADR-001: Legacy Prisma ORM Setup',
        spaceKey: 'ENG',
        url: 'https://example.atlassian.net/wiki/spaces/ENG/pages/12345601',
        docType: 'ADR',
        lifecycleStatus: 'SUPERSEDED',
        supersededByRef: 'ADR-002',
        confidence: 68,
        source: 'AUTO_CQL',
        rationale: 'Superseded ORM decision.',
        mustRules: ['Use Prisma Client'],
        mustNotRules: [],
        verificationChecks: [],
      },
    ],
    conflicts: [
      {
        id: 'conflict-1',
        severity: 'HIGH',
        pageIds: ['12345678', '99999999'],
        summary: 'REST webhook conflicts with GraphQL-only public API mandate.',
        recommendation: 'Confirm with architect whether webhooks are exempt from GraphQL-only rule.',
        detectedBy: 'HEURISTIC',
      },
    ],
    pinnedPageIds: [],
    removedPageIds: [],
    sourceHash: 'abc123',
    syncedTarget: 'CUSTOM_FIELD',
    auditLevel: 'AUTO_CQL',
  };
}

describe('formatAgentContextMarkdown', () => {
  it('renders managed marker, active specs, deprecated warnings, conflicts, and checklist', () => {
    const md = formatAgentContextMarkdown(buildBaseState());

    expect(md).toContain('<!-- SPECGUARD:MANAGED:v1 -->');
    expect(md).toContain('ADR-002: Database Access via Drizzle ORM');
    expect(md).toContain('Confluence Page ID: `12345678`');
    expect(md).toContain('**MUST:** Use Drizzle ORM repositories');
    expect(md).toContain('**MUST NOT:** Import Prisma Client');
    expect(md).toContain('[SUPERSEDED]');
    expect(md).toContain('by `ADR-002`');
    expect(md).toContain('[HIGH CONFLICT - HEURISTIC]');
    expect(md).toContain('- [ ] Fetched full Confluence content for Page IDs: `12345678`');
  });

  it('handles empty state cleanly', () => {
    const state = buildBaseState();
    state.docs = [];
    state.conflicts = [];
    const md = formatAgentContextMarkdown(state);

    expect(md).toContain('No active ADR or BA specifications currently linked');
    expect(md).toContain('No unresolved conflicts or deprecated specifications detected');
    expect(md).toContain('Confirmed no active SpecGuard constraints apply');
  });
});

describe('markdownToAdf', () => {
  it('produces valid ADF doc structure with headings, blockquotes, bullet lists, and inline marks', () => {
    const md = formatAgentContextMarkdown(buildBaseState());
    const adf = markdownToAdf(md);

    expect(adf.type).toBe('doc');
    expect(adf.version).toBe(1);
    expect(adf.content.length).toBeGreaterThan(3);
    expect(adf.content.some((n) => n.type === 'heading')).toBe(true);
    expect(adf.content.some((n) => n.type === 'blockquote')).toBe(true);
    expect(adf.content.some((n) => n.type === 'bulletList')).toBe(true);

    const serialized = JSON.stringify(adf);
    expect(serialized).toContain('SPECGUARD:MANAGED:v1');
    expect(serialized).toContain('"type":"strong"');
    expect(serialized).toContain('"type":"code"');
    expect(serialized).not.toContain('**MUST:**');
  });
});
