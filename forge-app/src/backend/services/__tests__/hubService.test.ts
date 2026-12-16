import { describe, expect, it } from 'vitest';
import { makeRuleKey } from '../../../shared/rules';
import type { IssueSpecState } from '../../../shared/types';
import {
  buildConfluenceMacroStatus,
  buildHubOverview,
  markPageDriftAcrossStates,
} from '../hubService';

function sampleStates(): IssueSpecState[] {
  const ruleText = 'Expose new REST endpoints on the public API gateway.';
  const ruleKey = makeRuleKey('MUST_NOT', ruleText);

  return [
    {
      issueKey: 'PROJ-1',
      projectKey: 'PROJ',
      docs: [
        {
          pageId: '101',
          title: 'ADR-003: Webhook Endpoints',
          spaceKey: 'ENG',
          url: 'https://example.atlassian.net/wiki/101',
          docType: 'ADR',
          lifecycleStatus: 'ACTIVE',
          confidence: 95,
          source: 'AUTO_CQL',
          rationale: 'Webhook security',
          mustRules: ['Verify X-Signature-256 HMAC'],
          mustNotRules: [],
          verificationChecks: ['MUST: Verify X-Signature-256 HMAC'],
          pageVersion: 2,
          latestPageVersion: 2,
        },
        {
          pageId: '102',
          title: 'ADR-006: GraphQL Public API',
          spaceKey: 'ENG',
          url: 'https://example.atlassian.net/wiki/102',
          docType: 'ADR',
          lifecycleStatus: 'ACTIVE',
          confidence: 88,
          source: 'MANUAL_PIN',
          rationale: 'GraphQL standard',
          mustRules: ['Serve public APIs on /graphql'],
          mustNotRules: [ruleText],
          verificationChecks: [],
          pageVersion: 1,
          latestPageVersion: 3,
        },
      ],
      conflicts: [
        {
          id: 'c-1',
          severity: 'HIGH',
          pageIds: ['101', '102'],
          summary: 'GraphQL vs REST conflict',
          recommendation: 'Clarify webhook exemption',
          detectedBy: 'ROVO',
        },
      ],
      disabledRules: { '102': [ruleKey] },
      ruleWaivers: {
        '102': [
          {
            ruleKey,
            ruleType: 'MUST_NOT',
            ruleText,
            reason: 'Webhooks exempt per ADR-003',
            waivedByAccountId: 'acc-1',
            waivedByName: 'Sarp',
            waivedAt: '2026-12-16T02:00:00.000Z',
          },
        ],
      },
      pinnedPageIds: ['102'],
      removedPageIds: [],
      sourceHash: 'h1',
      syncedTarget: 'MANAGED_COMMENT',
      auditLevel: 'ROVO_AUDITED',
    },
    {
      issueKey: 'OPS-4',
      projectKey: 'OPS',
      docs: [
        {
          pageId: '101',
          title: 'ADR-003: Webhook Endpoints',
          spaceKey: 'ENG',
          url: 'https://example.atlassian.net/wiki/101',
          docType: 'ADR',
          lifecycleStatus: 'ACTIVE',
          confidence: 92,
          source: 'AUTO_CQL',
          rationale: 'Webhook security',
          mustRules: ['Verify X-Signature-256 HMAC'],
          mustNotRules: [],
          verificationChecks: [],
          pageVersion: 2,
          latestPageVersion: 2,
        },
      ],
      conflicts: [],
      latestComplianceReport: {
        agentName: 'Claude Code',
        submittedAt: '2026-12-16T03:00:00.000Z',
        summary: 'All rules verified.',
        overallStatus: 'PASSED',
        passCount: 1,
        failCount: 0,
        waivedCount: 0,
        checks: [
          {
            ruleText: 'Verify X-Signature-256 HMAC',
            status: 'PASS',
            evidence: 'src/webhooks/handler.ts',
          },
        ],
      },
      pinnedPageIds: [],
      removedPageIds: [],
      sourceHash: 'h2',
      syncedTarget: 'MANAGED_COMMENT',
      auditLevel: 'AUTO_CQL',
    },
  ];
}

describe('hubService', () => {
  it('aggregates specs, blast radius, compliance score, waivers, and reports across projects', () => {
    const overview = buildHubOverview(sampleStates());
    expect(overview.projects).toEqual(['OPS', 'PROJ']);
    expect(overview.complianceScore).toBe(50);
    expect(overview.totals).toEqual({
      specs: 2,
      tickets: 2,
      conflicts: 1,
      driftSpecs: 1,
      waivers: 1,
      verifiedTickets: 1,
    });
    expect(overview.specs[0].pageId).toBe('102');
    expect(overview.specs[0].hasDrift).toBe(true);
    expect(overview.waivers[0].waivedBy).toBe('Sarp');
    expect(overview.complianceReports[0].agentName).toBe('Claude Code');

    const opsOnly = buildHubOverview(sampleStates(), 'ops');
    expect(opsOnly.tickets).toHaveLength(1);
    expect(opsOnly.complianceScore).toBe(100);
  });

  it('builds Confluence Macro live status for governed tickets', () => {
    const macro = buildConfluenceMacroStatus('101', sampleStates());
    expect(macro.spec?.affectedTicketKeys).toEqual(['OPS-4', 'PROJ-1']);
    expect(macro.governedTickets).toEqual([
      {
        issueKey: 'OPS-4',
        projectKey: 'OPS',
        status: 'COMPLIANT',
        auditLevel: 'AUTO_CQL',
        complianceStatus: 'PASSED',
      },
      {
        issueKey: 'PROJ-1',
        projectKey: 'PROJ',
        status: 'CONFLICT',
        auditLevel: 'ROVO_AUDITED',
        complianceStatus: 'PENDING',
      },
    ]);
  });

  it('marks Spec Drift only on states with older known Confluence versions', () => {
    const updated = markPageDriftAcrossStates('101', 5, sampleStates());
    expect(updated).toHaveLength(2);
    expect(updated[0].docs.find((d) => d.pageId === '101')?.latestPageVersion).toBe(5);

    const noChange = markPageDriftAcrossStates('101', 2, sampleStates());
    expect(noChange).toHaveLength(0);
  });
});
