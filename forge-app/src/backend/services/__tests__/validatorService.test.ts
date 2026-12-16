import { describe, expect, it } from 'vitest';
import { makeRuleKey } from '../../../shared/rules';
import type { IssueSpecState } from '../../../shared/types';
import { evaluateComplianceGate } from '../validatorService';

function makeBaseState(): IssueSpecState {
  return {
    issueKey: 'PROJ-42',
    projectKey: 'PROJ',
    docs: [
      {
        pageId: '101',
        title: 'ADR-002: Drizzle ORM',
        spaceKey: 'ENG',
        url: 'https://example.atlassian.net/wiki/101',
        docType: 'ADR',
        lifecycleStatus: 'ACTIVE',
        confidence: 95,
        source: 'AUTO_CQL',
        rationale: 'Database standard',
        mustRules: ['Use Drizzle ORM repositories'],
        mustNotRules: [],
        verificationChecks: ['MUST: Use Drizzle ORM repositories'],
        pageVersion: 1,
        latestPageVersion: 1,
      },
    ],
    conflicts: [],
    pinnedPageIds: [],
    removedPageIds: [],
    sourceHash: 'h1',
    syncedTarget: 'MANAGED_COMMENT',
    auditLevel: 'AUTO_CQL',
  };
}

describe('validatorService (jira:workflowValidator)', () => {
  it('allows transition when issue has no state or no linked specs', () => {
    expect(evaluateComplianceGate(undefined)).toEqual({ result: true });
    const empty = makeBaseState();
    empty.docs = [];
    expect(evaluateComplianceGate(empty)).toEqual({ result: true });
  });

  it('blocks transition on unresolved HIGH conflicts', () => {
    const state = makeBaseState();
    state.conflicts = [
      {
        id: 'c-1',
        severity: 'HIGH',
        pageIds: ['101', '102'],
        summary: 'REST vs GraphQL conflict',
        recommendation: 'Ask architect',
        detectedBy: 'HEURISTIC',
      },
    ];
    state.latestComplianceReport = {
      agentName: 'Cursor',
      submittedAt: '2026-12-16T01:00:00.000Z',
      summary: 'Verified.',
      overallStatus: 'PASSED',
      passCount: 1,
      failCount: 0,
      waivedCount: 0,
      checks: [],
    };

    const gate = evaluateComplianceGate(state);
    expect(gate.result).toBe(false);
    expect(gate.errorMessage).toContain('HIGH spec conflict');
  });

  it('blocks transition when a temporary waiver has expired', () => {
    const state = makeBaseState();
    const ruleText = 'Use Drizzle ORM repositories';
    const key = makeRuleKey('MUST', ruleText);
    state.disabledRules = { '101': [key] };
    state.ruleWaivers = {
      '101': [
        {
          ruleKey: key,
          ruleType: 'MUST',
          ruleText,
          reason: 'Temporary migration exemption',
          waivedByAccountId: 'acc-1',
          waivedAt: '2026-12-01T00:00:00.000Z',
          expiresAt: '2026-12-10',
        },
      ],
    };

    const gate = evaluateComplianceGate(state, '2026-12-16T12:00:00.000Z');
    expect(gate.result).toBe(false);
    expect(gate.errorMessage).toContain('expired rule waiver');
  });

  it('blocks transition when active MUST rules have no PASSED compliance report', () => {
    const state = makeBaseState();
    const gate = evaluateComplianceGate(state);
    expect(gate.result).toBe(false);
    expect(gate.errorMessage).toContain('have not been verified');
  });

  it('blocks transition when compliance report is outdated after spec drift', () => {
    const state = makeBaseState();
    state.docs[0].latestPageVersion = 2;
    state.latestComplianceReport = {
      agentName: 'Claude Code',
      submittedAt: '2026-12-16T01:00:00.000Z',
      summary: 'Verified v1.',
      overallStatus: 'PASSED',
      passCount: 1,
      failCount: 0,
      waivedCount: 0,
      verifiedSpecVersions: { '101': 1 },
      checks: [],
    };

    const gate = evaluateComplianceGate(state);
    expect(gate.result).toBe(false);
    expect(gate.errorMessage).toContain('OUTDATED');
  });

  it('allows transition when all rules are verified or covered by non-expired waivers', () => {
    const verified = makeBaseState();
    verified.latestComplianceReport = {
      agentName: 'Claude Code',
      submittedAt: '2026-12-16T01:00:00.000Z',
      summary: 'All passed.',
      overallStatus: 'PASSED',
      passCount: 1,
      failCount: 0,
      waivedCount: 0,
      verifiedSpecVersions: { '101': 1 },
      checks: [],
    };
    expect(evaluateComplianceGate(verified)).toEqual({ result: true });

    const waived = makeBaseState();
    const key = makeRuleKey('MUST', 'Use Drizzle ORM repositories');
    waived.disabledRules = { '101': [key] };
    waived.ruleWaivers = {
      '101': [
        {
          ruleKey: key,
          ruleType: 'MUST',
          ruleText: 'Use Drizzle ORM repositories',
          reason: 'Exempt',
          waivedByAccountId: 'acc-1',
          waivedAt: '2026-12-16T00:00:00.000Z',
          expiresAt: '2026-12-30',
        },
      ],
    };
    expect(evaluateComplianceGate(waived, '2026-12-16T12:00:00.000Z')).toEqual({
      result: true,
    });
  });
});
