import { describe, expect, it } from 'vitest';
import {
  classifyDocType,
  detectLifecycleStatus,
  extractRules,
  scoreCandidates,
} from '../scoringService';
import type { ConfluenceCandidate, JiraIssueData } from '../../../shared/types';

describe('scoringService', () => {
  it('classifies ADR, BA_SPEC, SECURITY, and ARCHITECTURE doc types', () => {
    expect(classifyDocType('ADR-002: Drizzle ORM', ['adr'])).toBe('ADR');
    expect(classifyDocType('BA-004: Cancellation Audit', ['ba-spec'])).toBe('BA_SPEC');
    expect(classifyDocType('Security Baseline', ['security'])).toBe('SECURITY');
    expect(classifyDocType('System Topology', ['architecture'])).toBe('ARCHITECTURE');
  });

  it('detects SUPERSEDED, DEPRECATED, DRAFT, and ACTIVE lifecycle statuses', () => {
    expect(
      detectLifecycleStatus('ADR-001: Prisma', ['adr', 'deprecated'], 'Status: Superseded by ADR-002')
    ).toEqual({ status: 'SUPERSEDED', supersededByRef: 'ADR-002' });

    expect(
      detectLifecycleStatus('[DEPRECATED] Old Auth', ['adr'], 'Legacy flow')
    ).toEqual({ status: 'DEPRECATED' });

    expect(
      detectLifecycleStatus('ADR-010: New Queue', ['draft'], 'Work in progress')
    ).toEqual({ status: 'DRAFT' });

    expect(
      detectLifecycleStatus('ADR-002: Drizzle ORM', ['adr'], 'Status: Accepted')
    ).toEqual({ status: 'ACTIVE' });
  });

  it('extracts MUST and MUST NOT rules and generates verification checks', () => {
    const body = [
      'Decision',
      '- MUST: Use Drizzle ORM repositories in src/db/repositories/ for all SQL queries.',
      '- MUST NOT: Import Prisma Client or write raw interpolated SQL.',
      '- REQUIRED: Parameterize every query input.',
    ].join('\n');

    const result = extractRules(body, 'ADR-002');
    expect(result.mustRules).toHaveLength(2);
    expect(result.mustNotRules).toHaveLength(1);
    expect(result.mustRules[0]).toContain('Drizzle ORM');
    expect(result.mustNotRules[0]).toContain('Prisma Client');
    expect(result.verificationChecks).toHaveLength(3);
  });

  it('ranks relevant Confluence candidates above unrelated docs and handles empty description', () => {
    const issue: JiraIssueData = {
      issueKey: 'PROJ-12',
      projectKey: 'PROJ',
      summary: 'Add webhook endpoint to process subscription cancellation events',
      descriptionText: '',
      labels: ['webhook', 'billing'],
      components: ['subscriptions'],
    };

    const candidates: ConfluenceCandidate[] = [
      {
        pageId: '101',
        title: 'ADR-003: Webhook Endpoints Must Enforce HMAC & Idempotency',
        spaceKey: 'ENG',
        url: 'https://example.atlassian.net/wiki/101',
        labels: ['adr', 'webhook'],
        plainText:
          'All webhook endpoints MUST verify HMAC signatures and require X-Idempotency-Key for subscription events.',
      },
      {
        pageId: '102',
        title: 'ADR-009: Frontend Button Color Tokens',
        spaceKey: 'ENG',
        url: 'https://example.atlassian.net/wiki/102',
        labels: ['adr', 'ui'],
        plainText: 'Primary buttons MUST use Atlassian Design System brand blue tokens.',
      },
    ];

    const matched = scoreCandidates(issue, candidates, 30);
    expect(matched.length).toBeGreaterThanOrEqual(1);
    expect(matched[0].pageId).toBe('101');
    expect(matched.some((d) => d.pageId === '102')).toBe(false);
  });

  it('matches all relevant single-domain ADRs on a multi-domain ticket without diluting scores', () => {
    const issue: JiraIssueData = {
      issueKey: 'KAN-1',
      projectKey: 'KAN',
      summary: 'Add webhook endpoint to process subscription cancellation events',
      descriptionText:
        'Implement a handler that receives billing provider subscription cancellation webhook events, updates the subscription record in PostgreSQL, and records the cancellation for finance & compliance reporting. Return appropriate HTTP errors on invalid payloads.',
      labels: ['webhook', 'subscriptions', 'billing'],
      components: [],
    };

    const candidates: ConfluenceCandidate[] = [
      {
        pageId: '1',
        title: 'ADR-001: Legacy Prisma ORM Usage',
        spaceKey: 'ENG',
        url: 'https://example.atlassian.net/wiki/1',
        labels: ['adr', 'deprecated'],
        plainText: 'Status: Superseded by ADR-002. Early prototypes used Prisma Client for PostgreSQL subscription and billing queries.',
      },
      {
        pageId: '2',
        title: 'ADR-002: Database Access via Drizzle ORM Repositories',
        spaceKey: 'ENG',
        url: 'https://example.atlassian.net/wiki/2',
        labels: ['adr'],
        plainText: 'MUST: Route all PostgreSQL reads and writes through Drizzle ORM repository modules for subscription, webhook, and audit table operations.',
      },
      {
        pageId: '3',
        title: 'ADR-003: Webhook Endpoints Must Enforce HMAC & Idempotency',
        spaceKey: 'ENG',
        url: 'https://example.atlassian.net/wiki/3',
        labels: ['adr'],
        plainText: 'MUST: Expose incoming billing and subscription webhooks as REST POST endpoints and verify X-Signature-256 HMAC and X-Idempotency-Key.',
      },
      {
        pageId: '4',
        title: 'BA-004: Subscription Cancellation Audit Trail & Grace Period',
        spaceKey: 'ENG',
        url: 'https://example.atlassian.net/wiki/4',
        labels: ['ba-spec'],
        plainText: 'Finance and Compliance require an audit_events record on subscription cancellation webhook events.',
      },
      {
        pageId: '5',
        title: 'ADR-005: API Errors Must Follow RFC 7807 Problem Details',
        spaceKey: 'ENG',
        url: 'https://example.atlassian.net/wiki/5',
        labels: ['adr'],
        plainText: 'MUST: Return application/problem+json RFC 7807 responses for HTTP errors and invalid payloads.',
      },
      {
        pageId: '6',
        title: 'ADR-009: Frontend Button Color Tokens',
        spaceKey: 'ENG',
        url: 'https://example.atlassian.net/wiki/6',
        labels: ['adr', 'ui'],
        plainText: 'Primary buttons MUST use Atlassian Design System brand blue tokens.',
      },
    ];

    const matched = scoreCandidates(issue, candidates, 45);
    const ids = matched.map((d) => d.pageId);
    expect(ids).toContain('1');
    expect(ids).toContain('2');
    expect(ids).toContain('3');
    expect(ids).toContain('4');
    expect(ids).toContain('5');
    expect(ids).not.toContain('6');
  });

  it('classifies RFC, PRD, Design Doc, and Security Policy terminologies accurately', () => {
    expect(classifyDocType('RFC-012: Event Bus Partitioning', ['rfc'])).toBe('ADR');
    expect(classifyDocType('PRD-007: Self-Serve Billing Portal', ['prd'])).toBe('BA_SPEC');
    expect(classifyDocType('Design Doc: Webhook Retry Queue', ['design-doc'])).toBe('ARCHITECTURE');
    expect(classifyDocType('SOC2 Audit Logging Standard', ['security-policy'])).toBe('SECURITY');
  });

  it('retains up to 15 rules per category, reports truncatedRuleCount above cap, and prefers uppercase RFC-2119 keywords', () => {
    const lines = [
      'Context',
      'We always try to keep service responses fast and predictable for teams.',
      'Teams do not typically deploy on Friday evenings unless required.',
      ...Array.from(
        { length: 17 },
        (_, idx) => `- MUST: Enforce guardrail requirement number ${idx + 1} across services.`
      ),
      '- MUST NOT: Bypass centralized request validation middleware.',
    ].join('\n');

    const extracted = extractRules(lines, 'ADR-020');
    expect(extracted.mustRules).toHaveLength(15);
    expect(extracted.mustNotRules).toHaveLength(1);
    expect(extracted.truncatedRuleCount).toBe(2);
    // Lowercase prose lines should not pollute extracted rules when uppercase RFC-2119 rules exist
    expect(
      extracted.mustRules.some((r) => r.includes('keep service responses fast'))
    ).toBe(false);
    expect(
      extracted.mustNotRules.some((r) => r.includes('deploy on Friday'))
    ).toBe(false);
  });

  it('populates sourceChars and truncatedRuleCount on scored candidates', () => {
    const issue: JiraIssueData = {
      issueKey: 'PROJ-20',
      projectKey: 'PROJ',
      summary: 'Enforce Kafka messaging baseline',
      descriptionText: 'Configure Kafka producers with schema registry.',
      labels: ['kafka'],
      components: ['messaging'],
    };
    const body = [
      'Kafka Messaging Standard',
      ...Array.from(
        { length: 16 },
        (_, idx) => `- MUST: Configure Kafka producer setting ${idx + 1} with schema registry.`
      ),
    ].join('\n');

    const matched = scoreCandidates(
      issue,
      [
        {
          pageId: '501',
          title: 'ADR-014: Kafka Messaging Standard',
          spaceKey: 'ENG',
          url: 'https://example.atlassian.net/wiki/501',
          labels: ['adr', 'kafka'],
          plainText: body,
        },
      ],
      30
    );

    expect(matched).toHaveLength(1);
    expect(matched[0].sourceChars).toBe(body.length);
    expect(matched[0].truncatedRuleCount).toBe(1);
  });
});
