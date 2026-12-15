import { describe, expect, it } from 'vitest';
import { makeRuleKey } from '../../../shared/rules';
import { detectConflicts } from '../conflictService';
import type { ConflictAlert, MatchedDocResult } from '../../../shared/types';

function makeDoc(overrides: Partial<MatchedDocResult>): MatchedDocResult {
  return {
    pageId: '1',
    title: 'Sample ADR',
    spaceKey: 'ENG',
    url: 'https://example.atlassian.net/wiki/1',
    docType: 'ADR',
    lifecycleStatus: 'ACTIVE',
    confidence: 90,
    source: 'AUTO_CQL',
    rationale: 'Test rationale',
    mustRules: [],
    mustNotRules: [],
    verificationChecks: [],
    ...overrides,
  };
}

describe('conflictService', () => {
  it('flags deprecated/superseded documents with MEDIUM warning', () => {
    const deprecated = makeDoc({
      pageId: '10',
      title: 'ADR-001: Prisma ORM',
      lifecycleStatus: 'SUPERSEDED',
      supersededByRef: 'ADR-002',
    });

    const alerts = detectConflicts([deprecated]);
    expect(alerts).toHaveLength(1);
    expect(alerts[0].severity).toBe('MEDIUM');
    expect(alerts[0].recommendation).toContain('ADR-002');
  });

  it('detects HIGH conflict when two active docs have opposing MUST vs MUST NOT polarity', () => {
    const restWebhook = makeDoc({
      pageId: '20',
      title: 'ADR-003: Webhook Endpoints',
      mustRules: ['Expose a REST webhook endpoint with HMAC signature validation.'],
    });
    const graphqlOnly = makeDoc({
      pageId: '21',
      title: 'ADR-006: GraphQL Public API',
      mustRules: ['Serve all public APIs over GraphQL.'],
      mustNotRules: ['Expose new REST endpoints on the public gateway.'],
    });

    const alerts = detectConflicts([restWebhook, graphqlOnly]);
    expect(alerts).toHaveLength(1);
    expect(alerts[0].severity).toBe('HIGH');
    expect(alerts[0].detectedBy).toBe('HEURISTIC');
    expect(alerts[0].summary).toContain('rest');
  });

  it('preserves valid Rovo conflicts only while referenced pages remain linked', () => {
    const docA = makeDoc({ pageId: '30', title: 'ADR-A' });
    const docB = makeDoc({ pageId: '31', title: 'ADR-B' });
    const rovoAlert: ConflictAlert = {
      id: 'rovo:30:31',
      severity: 'HIGH',
      pageIds: ['30', '31'],
      summary: 'Subtle semantic conflict',
      recommendation: 'Ask architect',
      detectedBy: 'ROVO',
    };

    expect(detectConflicts([docA, docB], [rovoAlert])).toHaveLength(1);
    expect(detectConflicts([docA], [rovoAlert])).toHaveLength(0);
  });

  it('does not false-positive on generic domain nouns like webhook between ADR-002 and ADR-003', () => {
    const adr002 = makeDoc({
      pageId: '40',
      title: 'ADR-002: Database Access via Drizzle ORM Repositories',
      mustRules: ['Use parameterized Drizzle query builders for every subscription, webhook, and audit table operation.'],
      mustNotRules: ['Import @prisma/client or instantiate Prisma Client anywhere in the codebase.'],
    });
    const adr003 = makeDoc({
      pageId: '41',
      title: 'ADR-003: Webhook Endpoints Must Enforce HMAC & Idempotency',
      mustRules: ['Expose incoming provider webhooks as dedicated REST POST endpoints.'],
      mustNotRules: ['Process a webhook payload or mutate subscription state before HMAC signature verification succeeds.'],
    });

    expect(detectConflicts([adr002, adr003])).toHaveLength(0);
  });

  it('clears a HIGH conflict immediately when the conflicting rule is waived in disabledRules', () => {
    const restWebhook = makeDoc({
      pageId: '20',
      title: 'ADR-003: Webhook Endpoints',
      mustRules: ['Expose a REST webhook endpoint with HMAC signature validation.'],
    });
    const graphqlOnly = makeDoc({
      pageId: '21',
      title: 'ADR-006: GraphQL Public API',
      mustRules: ['Serve all public APIs over GraphQL.'],
      mustNotRules: ['Expose new REST endpoints on the public gateway.'],
    });

    expect(detectConflicts([restWebhook, graphqlOnly])).toHaveLength(1);

    const disabledRules = {
      '21': [makeRuleKey('MUST_NOT', 'Expose new REST endpoints on the public gateway.')],
    };
    expect(detectConflicts([restWebhook, graphqlOnly], [], disabledRules)).toHaveLength(0);
  });
});
