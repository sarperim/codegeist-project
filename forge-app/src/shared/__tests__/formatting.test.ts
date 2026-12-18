import { describe, expect, it } from 'vitest';
import { formatAgentContextMarkdown, markdownToAdf } from '../formatting';
import { makeRuleKey } from '../rules';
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
  it('renders clean header, active specs, deprecated warnings, conflicts, checklist, and footer without raw HTML comments', () => {
    const md = formatAgentContextMarkdown(buildBaseState());

    expect(md).not.toContain('<!--');
    expect(md).toContain('# SpecGuard Agent Context');
    expect(md).toContain('Managed by SpecGuard · Do not edit manually');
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

  it('renders waived exceptions, custom ticket rules, and stale version warnings', () => {
    const state = buildBaseState();
    state.docs[0].pageVersion = 1;
    state.docs[0].latestPageVersion = 3;
    state.disabledRules = {
      '12345678': [
        makeRuleKey(
          'MUST',
          'Use Drizzle ORM repositories in src/db/repositories/ for all SQL queries.'
        ),
      ],
    };
    state.customRules = [
      {
        id: 'c1',
        ruleType: 'MUST_NOT',
        text: 'Modify legacy billing_v1 table.',
        enabled: true,
      },
      {
        id: 'c2',
        ruleType: 'MUST',
        text: 'Disabled custom rule should not appear.',
        enabled: false,
      },
    ];

    const md = formatAgentContextMarkdown(state);
    expect(md).toContain('## Ticket-Specific Custom Guardrails');
    expect(md).toContain('**MUST NOT:** Modify legacy billing_v1 table.');
    expect(md).not.toContain('Disabled custom rule should not appear.');
    expect(md).toContain('### Waived Rules (Ticket Exceptions)');
    expect(md).toContain('*Waived (ADR-002: Database Access via Drizzle ORM):*');
    expect(md).toContain('[STALE SPEC]');
    expect(md).toContain('`v1` -> `v3`');
  });

  it('marks conflicted active rules with **[CONFLICT]** in Agent Context', () => {
    const state = buildBaseState();
    state.docs[0].mustRules = [
      'Serve all public APIs over GraphQL.',
      'Use Drizzle ORM repositories in src/db/repositories/.',
    ];
    state.conflicts = [
      {
        id: 'rovo-1',
        severity: 'HIGH',
        pageIds: ['12345678', '99999999'],
        summary: 'GraphQL vs REST conflict.',
        recommendation: 'Pick one protocol.',
        detectedBy: 'ROVO',
      },
    ];

    const md = formatAgentContextMarkdown(state);
    expect(md).toContain('**MUST:** **[CONFLICT]** Serve all public APIs over GraphQL.');
    expect(md).toContain('**MUST:** Use Drizzle ORM repositories in src/db/repositories/.');
    expect(md).not.toContain('**[CONFLICT]** Use Drizzle ORM');
  });

  it('renders auditable waiver details and latest agent compliance report', () => {
    const state = buildBaseState();
    const ruleText = 'Use Drizzle ORM repositories in src/db/repositories/ for all SQL queries.';
    const ruleKey = makeRuleKey('MUST', ruleText);
    state.disabledRules = { '12345678': [ruleKey] };
    state.ruleWaivers = {
      '12345678': [
        {
          ruleKey,
          ruleType: 'MUST',
          ruleText,
          reason: 'Temporary exemption for read-only reporting query.',
          waivedByAccountId: 'acc-9',
          waivedByName: 'Sarp',
          waivedAt: '2026-12-16T03:00:00.000Z',
        },
      ],
    };
    state.latestComplianceReport = {
      agentName: 'Cursor',
      submittedAt: '2026-12-16T03:05:00.000Z',
      summary: 'Implemented webhook handler cleanly.',
      overallStatus: 'PASSED',
      passCount: 1,
      failCount: 0,
      waivedCount: 1,
      checks: [
        {
          ruleText: 'Import Prisma Client or write raw interpolated SQL.',
          status: 'PASS',
          evidence: 'No Prisma imports in src/server.ts',
        },
      ],
    };

    const md = formatAgentContextMarkdown(state);
    expect(md).toContain('By Sarp on 2026-12-16; Reason:* Temporary exemption for read-only reporting query.');
    expect(md).toContain('## Latest Agent Compliance Report');
    expect(md).toContain('**Status:** `PASSED` | **Agent:** Cursor');
    expect(md).toContain('**[PASS]** Import Prisma Client or write raw interpolated SQL.');
  });

  it('renders [SHIPPED SPEC DRIFT], rule-level diffs, and outdated report marker for implemented tickets', () => {
    const state = buildBaseState();
    state.issueStatusName = 'Done';
    state.issueStatusCategory = 'done';
    state.docs[0].pageVersion = 1;
    state.docs[0].latestPageVersion = 2;
    state.docs[0].driftDiff = {
      fromVersion: 1,
      toVersion: 2,
      addedMust: ['Enforce connection pooling'],
      removedMust: [],
      addedMustNot: ['Log SQL bind parameters'],
      removedMustNot: [],
      detectedAt: '2026-12-16T10:00:00.000Z',
    };
    state.latestComplianceReport = {
      agentName: 'Cursor',
      submittedAt: '2026-12-16T03:05:00.000Z',
      summary: 'Implemented v1.',
      overallStatus: 'PASSED',
      passCount: 1,
      failCount: 0,
      waivedCount: 0,
      checks: [],
    };

    const md = formatAgentContextMarkdown(state);
    expect(md).toContain('[SHIPPED SPEC DRIFT]');
    expect(md).toContain('`+ MUST:` Enforce connection pooling');
    expect(md).toContain('`+ MUST NOT:` Log SQL bind parameters');
    expect(md).toContain('OUTDATED — spec changed after verification');
  });

  it('renders [EXPIRED WAIVER] warning and follow-up ticket metadata', () => {
    const state = buildBaseState();
    state.conflicts = [];
    const ruleText = 'Use Drizzle ORM repositories in src/db/repositories/ for all SQL queries.';
    const ruleKey = makeRuleKey('MUST', ruleText);
    state.disabledRules = { '12345678': [ruleKey] };
    state.ruleWaivers = {
      '12345678': [
        {
          ruleKey,
          ruleType: 'MUST',
          ruleText,
          reason: 'Temporary exemption',
          waivedByAccountId: 'acc-1',
          waivedByName: 'Sarp',
          waivedAt: '2026-12-01T00:00:00.000Z',
          expiresAt: '2026-12-05',
          followUpIssueKey: 'PROJ-77',
        },
      ],
    };

    const md = formatAgentContextMarkdown(state);
    expect(md).toContain('EXPIRED (2026-12-05)');
    expect(md).toContain('Follow-up: PROJ-77');
    expect(md).toContain('[EXPIRED WAIVER]');
  });

  it('notes when rules were truncated and points coding agents to the full Confluence page', () => {
    const state = buildBaseState();
    state.docs[0].truncatedRuleCount = 3;

    const md = formatAgentContextMarkdown(state);
    expect(md).toContain('+3 more rule(s) truncated — read full Confluence page `12345678`');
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
    expect(serialized).toContain('Managed by SpecGuard');
    expect(serialized).toContain('"type":"strong"');
    expect(serialized).toContain('"type":"code"');
    expect(serialized).not.toContain('**MUST:**');
  });
});
