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
});
