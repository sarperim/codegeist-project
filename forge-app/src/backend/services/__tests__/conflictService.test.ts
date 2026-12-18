import { describe, expect, it } from 'vitest';
import { getConflictingRuleMapForDoc, makeRuleKey } from '../../../shared/rules';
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

  it('populates conflictingRuleKeys on heuristic conflicts and suppresses resolved Rovo conflicts', () => {
    const restWebhook = makeDoc({
      pageId: '20',
      title: 'ADR-003: Webhook Endpoints',
      mustRules: [
        'Expose a REST webhook endpoint with HMAC signature validation.',
        'Require X-Idempotency-Key header.',
      ],
    });
    const graphqlOnly = makeDoc({
      pageId: '21',
      title: 'ADR-006: GraphQL Public API',
      mustRules: ['Serve all public APIs over GraphQL.'],
      mustNotRules: ['Expose new REST endpoints on the public gateway.'],
    });

    const heuristicAlerts = detectConflicts([restWebhook, graphqlOnly]);
    expect(heuristicAlerts).toHaveLength(1);
    expect(heuristicAlerts[0].conflictingRuleKeys?.['20']).toEqual([
      makeRuleKey('MUST', 'Expose a REST webhook endpoint with HMAC signature validation.'),
    ]);
    expect(heuristicAlerts[0].conflictingRuleKeys?.['21']).toEqual([
      makeRuleKey('MUST_NOT', 'Expose new REST endpoints on the public gateway.'),
    ]);

    const rovoAlert: ConflictAlert = {
      id: 'rovo:20:21',
      severity: 'HIGH',
      pageIds: ['20', '21'],
      summary: 'Conflicting API protocols for webhooks: GraphQL vs REST.',
      recommendation: 'Confirm if webhooks are an exception to the GraphQL-only rule.',
      detectedBy: 'ROVO',
    };
    expect(detectConflicts([restWebhook, graphqlOnly], [rovoAlert])).toHaveLength(2);
    expect(
      detectConflicts([restWebhook, graphqlOnly], [rovoAlert], undefined, ['rovo:20:21'])
    ).toHaveLength(1);
  });

  it('matches only conflicted rules in getConflictingRuleMapForDoc and clears when disabled', () => {
    const adr003 = makeDoc({
      pageId: '20',
      title: 'ADR-003: Webhook Endpoints',
      mustRules: [
        'Expose incoming provider webhooks as dedicated REST POST endpoints under /webhooks/*.',
        'Require and persist the X-Idempotency-Key header.',
      ],
    });
    const adr006 = makeDoc({
      pageId: '21',
      title: 'ADR-006: GraphQL Public API',
      mustRules: ['Serve all newly added external endpoints through GraphQL mutations and queries on /graphql.'],
      mustNotRules: ['Expose new REST endpoints on the public API gateway.'],
    });

    const rovoAlert: ConflictAlert = {
      id: 'rovo:0:20:21',
      severity: 'HIGH',
      pageIds: ['20', '21'],
      summary: 'Conflicting API protocols for webhooks: GraphQL vs REST.',
      recommendation: 'ADR-006 mandates GraphQL, but ADR-003 requires REST POST endpoints.',
      detectedBy: 'ROVO',
    };

    const map003 = getConflictingRuleMapForDoc(adr003, [rovoAlert]);
    expect(
      map003.has(
        makeRuleKey(
          'MUST',
          'Expose incoming provider webhooks as dedicated REST POST endpoints under /webhooks/*.'
        )
      )
    ).toBe(true);
    expect(
      map003.has(makeRuleKey('MUST', 'Require and persist the X-Idempotency-Key header.'))
    ).toBe(false);

    const map006 = getConflictingRuleMapForDoc(adr006, [rovoAlert]);
    expect(
      map006.has(
        makeRuleKey(
          'MUST',
          'Serve all newly added external endpoints through GraphQL mutations and queries on /graphql.'
        )
      )
    ).toBe(true);
    expect(
      map006.has(makeRuleKey('MUST_NOT', 'Expose new REST endpoints on the public API gateway.'))
    ).toBe(true);

    const disabledRules = {
      '21': [makeRuleKey('MUST_NOT', 'Expose new REST endpoints on the public API gateway.')],
    };
    const map006AfterWaive = getConflictingRuleMapForDoc(adr006, [rovoAlert], disabledRules);
    expect(
      map006AfterWaive.has(
        makeRuleKey('MUST_NOT', 'Expose new REST endpoints on the public API gateway.')
      )
    ).toBe(false);
  });

  it('detects HIGH conflict when ticket text affirmatively proposes a term forbidden by MUST NOT', () => {
    const graphqlOnly = makeDoc({
      pageId: '30',
      title: 'ADR-030: Public Partner API Must Use GraphQL Only',
      mustRules: ['Serve every new public partner endpoint through GraphQL.'],
      mustNotRules: ['Expose new REST endpoints on the public API gateway, including webhook routes.'],
    });

    const alerts = detectConflicts(
      [graphqlOnly],
      [],
      undefined,
      undefined,
      'Expose public REST webhook gateway endpoint for GraphQL billing clients'
    );
    expect(alerts).toHaveLength(1);
    expect(alerts[0].id).toBe('heuristic:ticket:30');
    expect(alerts[0].severity).toBe('HIGH');
    expect(alerts[0].detectedBy).toBe('HEURISTIC');
    expect(alerts[0].summary).toContain('rest');
    expect(alerts[0].conflictingRuleKeys?.['30']).toEqual([
      makeRuleKey(
        'MUST_NOT',
        'Expose new REST endpoints on the public API gateway, including webhook routes.'
      ),
    ]);

    const waived = detectConflicts(
      [graphqlOnly],
      [],
      {
        '30': [
          makeRuleKey(
            'MUST_NOT',
            'Expose new REST endpoints on the public API gateway, including webhook routes.'
          ),
        ],
      },
      undefined,
      'Expose public REST webhook gateway endpoint for GraphQL billing clients'
    );
    expect(waived).toHaveLength(0);
  });

  it('does not false-positive on migration or removal tickets mentioning a MUST NOT term', () => {
    const drizzleAdr = makeDoc({
      pageId: '40',
      title: 'ADR-002: Database Access via Drizzle ORM Repositories',
      mustRules: ['Route all PostgreSQL reads and writes through Drizzle ORM repositories.'],
      mustNotRules: ['Import @prisma/client or instantiate Prisma Client anywhere in the codebase.'],
    });

    const alerts = detectConflicts(
      [drizzleAdr],
      [],
      undefined,
      undefined,
      'Migrate legacy Prisma Client subscription queries to PostgreSQL Drizzle repositories'
    );
    expect(alerts).toHaveLength(0);
  });

  it('does not false-positive on "encrypt data at rest" vs "REST endpoints" or "session timeout"', () => {
    const encryptionPolicy = makeDoc({
      pageId: '50',
      title: 'SEC-001: Encryption & Idle Timeout Standard',
      mustRules: [
        'Encrypt all customer data at rest with AES-256-GCM.',
        'Enforce a 30-minute session timeout for idle operator consoles.',
      ],
    });
    const graphqlAndJwt = makeDoc({
      pageId: '51',
      title: 'ADR-006: GraphQL & Stateless Auth',
      mustRules: ['Serve public APIs through GraphQL with stateless JWT auth.'],
      mustNotRules: [
        'Expose new REST endpoints on the public gateway.',
        'Store server-side session cookies in API microservices.',
      ],
    });

    expect(detectConflicts([encryptionPolicy, graphqlAndJwt])).toHaveLength(0);
  });

  it('detects dynamic conflicts beyond the built-in term list (MEDIUM) and upgrades via custom conflictTerms (HIGH)', () => {
    const kafkaMandate = makeDoc({
      pageId: '60',
      title: 'ADR-014: Event Streaming via Kafka',
      mustRules: ['Publish all billing domain events to Kafka topics.'],
    });
    const kafkaBan = makeDoc({
      pageId: '61',
      title: 'ADR-019: Serverless Messaging Standard',
      mustRules: ['Use managed SQS FIFO queues for asynchronous jobs.'],
      mustNotRules: ['Introduce Kafka clusters or Kafka producers in the monolith.'],
    });

    const dynamicAlerts = detectConflicts([kafkaMandate, kafkaBan]);
    expect(dynamicAlerts).toHaveLength(1);
    expect(dynamicAlerts[0].severity).toBe('MEDIUM');
    expect(dynamicAlerts[0].summary.toLowerCase()).toContain('kafka');
    expect(dynamicAlerts[0].conflictingRuleKeys?.['60']).toHaveLength(1);
    expect(dynamicAlerts[0].conflictingRuleKeys?.['61']).toHaveLength(1);

    const upgradedAlerts = detectConflicts(
      [kafkaMandate, kafkaBan],
      [],
      undefined,
      undefined,
      undefined,
      ['kafka']
    );
    expect(upgradedAlerts).toHaveLength(1);
    expect(upgradedAlerts[0].severity).toBe('HIGH');

    const resolvedAlerts = detectConflicts(
      [kafkaMandate, kafkaBan],
      [],
      undefined,
      ['heuristic:60:61']
    );
    expect(resolvedAlerts).toHaveLength(0);
  });
});
