import { describe, expect, it } from 'vitest';
import { formatExecutiveGovernanceReport } from '../../../shared/governanceReport';
import {
  buildSpecGuardEntityProperty,
  computeSpecDriftDiff,
  makeRuleKey,
} from '../../../shared/rules';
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
      shippedDriftTickets: 0,
      waivers: 1,
      expiredWaivers: 0,
      uncoveredHighRiskTickets: 0,
      verifiedTickets: 1,
    });
    expect(overview.specs[0].pageId).toBe('102');
    expect(overview.specs[0].hasDrift).toBe(true);
    expect(overview.waivers[0].waivedBy).toBe('Sarp');
    expect(overview.complianceReports[0].agentName).toBe('Claude Code');
    expect(overview.conflictQueue).toHaveLength(1);
    expect(overview.conflictQueue[0].issueKey).toBe('PROJ-1');
    expect(overview.ruleStats).toEqual({
      activeRulesEnforced: 3,
      waivedRulesCount: 1,
      customRulesCount: 0,
      agentChecksPassed: 1,
    });
    expect(overview.tickets.find((t) => t.issueKey === 'PROJ-1')?.linkedSpecs).toHaveLength(2);

    const enriched = buildHubOverview(sampleStates(), undefined, {
      issueSummaries: { 'PROJ-1': 'Add webhook endpoint' },
      catalogCandidates: [
        {
          pageId: '101',
          title: 'ADR-003: Webhook Endpoints',
          spaceKey: 'ENG',
          url: 'https://example.atlassian.net/wiki/101',
          labels: ['adr'],
          plainText: 'Webhook rules',
        },
        {
          pageId: '199',
          title: 'ADR-005: RFC 7807 Problem Details',
          spaceKey: 'ENG',
          url: 'https://example.atlassian.net/wiki/199',
          labels: ['adr'],
          plainText: 'Error format',
        },
      ],
    });
    expect(enriched.tickets.find((t) => t.issueKey === 'PROJ-1')?.issueSummary).toBe(
      'Add webhook endpoint'
    );
    expect(enriched.unlinkedSpecs).toHaveLength(1);
    expect(enriched.unlinkedSpecs[0].pageId).toBe('199');

    const reportMd = formatExecutiveGovernanceReport(enriched);
    expect(reportMd).toContain('# SpecGuard Executive Governance Report');
    expect(reportMd).toContain('**Compliance Score:** 50%');
    expect(reportMd).toContain('GraphQL vs REST conflict');
    expect(reportMd).toContain('By Sarp on 2026-12-16');
    expect(reportMd).toContain('Claude Code');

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

  it('detects Shipped Feature Drift, computes rule-level diffs, and flags outdated compliance reports', () => {
    const states = sampleStates();
    const updatedStates = markPageDriftAcrossStates('101', 3, states, {
      mustRules: [
        'Verify X-Signature-256 HMAC',
        'Enforce 5-minute timestamp replay window',
      ],
      mustNotRules: ['Accept unsigned webhook payloads'],
    });

    const opsState = updatedStates.find((s) => s.issueKey === 'OPS-4')!;
    opsState.issueStatusName = 'Done';
    opsState.issueStatusCategory = 'done';

    const diff = computeSpecDriftDiff(
      states[0].docs[0],
      {
        mustRules: ['Verify X-Signature-256 HMAC', 'Enforce 5-minute timestamp replay window'],
        mustNotRules: ['Accept unsigned webhook payloads'],
      },
      3
    );
    expect(diff.addedMust).toEqual(['Enforce 5-minute timestamp replay window']);
    expect(diff.addedMustNot).toEqual(['Accept unsigned webhook payloads']);
    expect(diff.removedMust).toEqual([]);

    const overview = buildHubOverview(updatedStates);
    expect(overview.totals.shippedDriftTickets).toBe(1);
    expect(overview.shippedDriftQueue).toHaveLength(1);
    expect(overview.shippedDriftQueue[0].issueKey).toBe('OPS-4');
    expect(overview.shippedDriftQueue[0].addedRules).toEqual([
      'MUST: Enforce 5-minute timestamp replay window',
      'MUST NOT: Accept unsigned webhook payloads',
    ]);
    expect(overview.shippedDriftQueue[0].affectedFiles).toEqual([
      'src/webhooks/handler.ts',
    ]);

    const opsTicket = overview.tickets.find((t) => t.issueKey === 'OPS-4')!;
    expect(opsTicket.hasShippedDrift).toBe(true);
    expect(opsTicket.complianceOutdated).toBe(true);

    const macro = buildConfluenceMacroStatus('101', updatedStates);
    const opsMacro = macro.governedTickets.find((t) => t.issueKey === 'OPS-4')!;
    expect(opsMacro.status).toBe('SHIPPED_DRIFT');
    expect(opsMacro.addedRuleCount).toBe(2);
    expect(opsMacro.removedRuleCount).toBe(0);
  });

  it('tracks expired waivers, most-waived hotspots, uncovered high-risk tickets, and JQL entity properties', () => {
    const states = sampleStates();
    const ruleText = 'Expose new REST endpoints on the public API gateway.';
    const ruleKey = makeRuleKey('MUST_NOT', ruleText);
    states[0].ruleWaivers!['102'][0].expiresAt = '2026-12-10';
    states[0].ruleWaivers!['102'][0].followUpIssueKey = 'PROJ-99';

    // Second ticket waiving the exact same rule to trigger a hotspot
    states[1].docs.push({
      ...states[0].docs[1],
      latestPageVersion: 1,
      pageVersion: 1,
    });
    states[1].disabledRules = { '102': [ruleKey] };
    states[1].ruleWaivers = {
      '102': [
        {
          ruleKey,
          ruleType: 'MUST_NOT',
          ruleText,
          reason: 'Legacy gateway exemption',
          waivedByAccountId: 'acc-2',
          waivedByName: 'Alice',
          waivedAt: '2026-12-15T00:00:00.000Z',
          expiresAt: '2026-12-30',
        },
      ],
    };

    const overview = buildHubOverview(states, undefined, {
      nowIso: '2026-12-16T12:00:00.000Z',
      recentProjectIssues: [
        {
          issueKey: 'PROJ-88',
          projectKey: 'PROJ',
          summary: 'Implement OAuth payment webhook token rotation',
          descriptionText: 'Handle PII and billing secrets securely.',
          statusName: 'In Progress',
          statusCategory: 'indeterminate',
        },
      ],
    });

    expect(overview.totals.expiredWaivers).toBe(1);
    expect(overview.totals.uncoveredHighRiskTickets).toBe(1);
    expect(overview.expiredWaiverQueue).toHaveLength(1);
    expect(overview.expiredWaiverQueue[0].followUpIssueKey).toBe('PROJ-99');
    expect(overview.waiverHotspots).toHaveLength(1);
    expect(overview.waiverHotspots[0].waiverCount).toBe(2);
    expect(overview.uncoveredHighRiskTickets[0].issueKey).toBe('PROJ-88');
    expect(overview.uncoveredHighRiskTickets[0].matchedRiskKeywords).toContain('oauth');
    expect(overview.uncoveredHighRiskTickets[0].matchedRiskKeywords).toContain('payment');

    const jqlProp = buildSpecGuardEntityProperty(states[0], '2026-12-16T12:00:00.000Z');
    expect(jqlProp.status).toBe('CONFLICT');
    expect(jqlProp.expiredWaiverCount).toBe(1);
    expect(jqlProp.nextWaiverExpiry).toBe('2026-12-10');
  });

  it('aggregates multiple Spec Drift, Shipped Feature Drift, and Expired Waiver tickets simultaneously', () => {
    const base = sampleStates();
    const ruleText = 'Verify X-Signature-256 HMAC';
    const ruleKey = makeRuleKey('MUST', ruleText);

    // Ticket A & B: 2 Shipped Feature Drift tickets
    const shipped1: IssueSpecState = {
      ...base[1],
      issueKey: 'PROJ-20',
      issueStatusName: 'Done',
      issueStatusCategory: 'done',
      docs: [{ ...base[1].docs[0], pageVersion: 1, latestPageVersion: 2 }],
    };
    const shipped2: IssueSpecState = {
      ...base[1],
      issueKey: 'PROJ-21',
      issueStatusName: 'Done',
      issueStatusCategory: 'done',
      docs: [{ ...base[1].docs[0], pageVersion: 1, latestPageVersion: 3 }],
    };

    // Ticket C & D: 2 Open Spec Drift tickets
    const specDrift1: IssueSpecState = {
      ...base[1],
      issueKey: 'PROJ-22',
      latestComplianceReport: undefined,
      issueStatusCategory: 'indeterminate',
      docs: [{ ...base[1].docs[0], pageVersion: 1, latestPageVersion: 2 }],
    };
    const specDrift2: IssueSpecState = {
      ...base[1],
      issueKey: 'PROJ-23',
      latestComplianceReport: undefined,
      issueStatusCategory: 'new',
      docs: [{ ...base[1].docs[0], pageVersion: 1, latestPageVersion: 2 }],
    };

    // Ticket E & F: 2 Expired Waiver tickets on the same rule (Hotspot)
    const exp1: IssueSpecState = {
      ...base[1],
      issueKey: 'PROJ-24',
      latestComplianceReport: undefined,
      disabledRules: { '101': [ruleKey] },
      ruleWaivers: {
        '101': [
          {
            ruleKey,
            ruleType: 'MUST',
            ruleText,
            reason: 'Legacy handler 1',
            waivedByAccountId: 'u1',
            waivedAt: '2026-12-01T00:00:00.000Z',
            expiresAt: '2026-12-10',
          },
        ],
      },
    };
    const exp2: IssueSpecState = {
      ...base[1],
      issueKey: 'PROJ-25',
      latestComplianceReport: undefined,
      disabledRules: { '101': [ruleKey] },
      ruleWaivers: {
        '101': [
          {
            ruleKey,
            ruleType: 'MUST',
            ruleText,
            reason: 'Legacy handler 2',
            waivedByAccountId: 'u2',
            waivedAt: '2026-12-02T00:00:00.000Z',
            expiresAt: '2026-12-12',
          },
        ],
      },
    };

    const overview = buildHubOverview(
      [shipped1, shipped2, specDrift1, specDrift2, exp1, exp2],
      undefined,
      { nowIso: '2026-12-17T00:00:00.000Z' }
    );

    expect(overview.totals.shippedDriftTickets).toBe(2);
    expect(overview.totals.expiredWaivers).toBe(2);
    expect(overview.shippedDriftQueue).toHaveLength(2);
    expect(overview.expiredWaiverQueue).toHaveLength(2);
    expect(overview.waiverHotspots).toHaveLength(1);
    expect(overview.waiverHotspots[0].waiverCount).toBe(2);
    expect(overview.waiverHotspots[0].expiredCount).toBe(2);
    expect(overview.tickets.filter((t) => t.driftCount > 0)).toHaveLength(4);
  });
});
