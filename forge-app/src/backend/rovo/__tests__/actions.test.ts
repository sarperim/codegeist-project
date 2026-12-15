import { describe, expect, it } from 'vitest';
import {
  buildMcpChecklistResponse,
  buildMcpGuardrailsResponse,
} from '../actions';
import { sanitizeDocForStorage } from '../../services/kvsService';
import { makeRuleKey } from '../../../shared/rules';
import type { IssueSpecState } from '../../../shared/types';

function makeState(): IssueSpecState {
  return {
    issueKey: 'PROJ-12',
    projectKey: 'PROJ',
    docs: [
      {
        pageId: '1001',
        title: 'ADR-002: Drizzle ORM',
        spaceKey: 'ENG',
        url: 'https://example.atlassian.net/wiki/1001',
        docType: 'ADR',
        lifecycleStatus: 'ACTIVE',
        confidence: 95,
        source: 'ROVO_AUDIT',
        rationale: 'DB access standard',
        mustRules: ['Use Drizzle ORM repositories'],
        mustNotRules: ['Import Prisma Client'],
        verificationChecks: ['MUST: Use Drizzle ORM repositories'],
      },
      {
        pageId: '1000',
        title: 'ADR-001: Prisma ORM',
        spaceKey: 'ENG',
        url: 'https://example.atlassian.net/wiki/1000',
        docType: 'ADR',
        lifecycleStatus: 'SUPERSEDED',
        supersededByRef: 'ADR-002',
        confidence: 65,
        source: 'AUTO_CQL',
        rationale: 'Legacy ORM',
        mustRules: ['Use Prisma'],
        mustNotRules: [],
        verificationChecks: [],
      },
    ],
    conflicts: [
      {
        id: 'rovo:1',
        severity: 'HIGH',
        pageIds: ['1001', '1002'],
        summary: 'REST vs GraphQL conflict',
        recommendation: 'Ask architect',
        detectedBy: 'ROVO',
      },
    ],
    pinnedPageIds: [],
    removedPageIds: [],
    sourceHash: 'hash',
    syncedTarget: 'CUSTOM_FIELD',
    auditLevel: 'ROVO_AUDITED',
  };
}

describe('rovo:mcp response builders', () => {
  it('separates active specs from deprecated warnings and surfaces blocking conflict instruction', () => {
    const res = buildMcpGuardrailsResponse(makeState());
    expect(res.issueKey).toBe('PROJ-12');
    expect(res.auditLevel).toBe('ROVO_AUDITED');
    expect(res.activeSpecs).toHaveLength(1);
    expect(res.activeSpecs[0].pageId).toBe('1001');
    expect(res.warnings).toHaveLength(1);
    expect(res.warnings[0].lifecycleStatus).toBe('SUPERSEDED');
    expect(res.instruction).toContain('BLOCKING CONFLICT DETECTED');
  });

  it('builds checklist items only from active/draft docs and flags blocking conflicts', () => {
    const checklistRes = buildMcpChecklistResponse(makeState());
    expect(checklistRes.hasBlockingConflicts).toBe(true);
    expect(checklistRes.checklist).toHaveLength(2);
    expect(checklistRes.checklist[0].ruleType).toBe('MUST');
    expect(checklistRes.checklist[1].ruleType).toBe('MUST_NOT');
  });

  it('sanitizes partial Rovo save-issue-guardrails payloads without spaceKey or verificationChecks', () => {
    const sanitized = sanitizeDocForStorage({
      pageId: '3538945',
      title: 'BA-004: Subscription Cancellation Audit Trail & Grace Period',
      url: 'https://one-atlas-uazk.atlassian.net/wiki/spaces/oneatlass/pages/3538945/BA-004',
      docType: 'BA_SPEC',
      lifecycleStatus: 'ACTIVE',
      confidence: 99,
      mustRules: ['Write an audit_events record.'],
      mustNotRules: ['Log raw PII.'],
    });

    expect(sanitized.spaceKey).toBe('oneatlass');
    expect(sanitized.verificationChecks).toEqual([
      'MUST: Write an audit_events record.',
      'MUST NOT: Log raw PII.',
    ]);
  });

  it('excludes waived rules, includes custom rules, and reports stale specs in MCP responses', () => {
    const state = makeState();
    state.docs[0].pageVersion = 2;
    state.docs[0].latestPageVersion = 4;
    state.disabledRules = {
      '1001': [makeRuleKey('MUST_NOT', 'Import Prisma Client')],
    };
    state.customRules = [
      { id: 'c1', ruleType: 'MUST', text: 'Require correlationId header', enabled: true },
    ];

    const guardrails = buildMcpGuardrailsResponse(state);
    expect(guardrails.activeSpecs[0].mustNotRules).toEqual([]);
    expect(guardrails.waivedRules).toHaveLength(1);
    expect(guardrails.customRules).toHaveLength(1);
    expect(guardrails.staleSpecs).toEqual([
      { pageId: '1001', title: 'ADR-002: Drizzle ORM', linkedVersion: 2, latestVersion: 4 },
    ]);

    const checklist = buildMcpChecklistResponse(state);
    expect(checklist.checklist.some((c) => c.requirement === 'Import Prisma Client')).toBe(false);
    expect(checklist.checklist.some((c) => c.requirement === 'Require correlationId header')).toBe(true);
  });
});
