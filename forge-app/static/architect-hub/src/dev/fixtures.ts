import type {
  HubOverviewResponse,
  HubSpecSummary,
  HubTicketSummary,
} from '../../../../src/shared/types';

const BASE = 'https://example.atlassian.net/wiki/spaces/ENG/pages';

function spec(p: Partial<HubSpecSummary> & Pick<HubSpecSummary, 'pageId' | 'title'>): HubSpecSummary {
  return {
    spaceKey: 'ENG',
    url: `${BASE}/${p.pageId}`,
    docType: 'ADR',
    lifecycleStatus: 'ACTIVE',
    mustRules: [],
    mustNotRules: [],
    pageVersion: 1,
    latestPageVersion: 1,
    hasDrift: false,
    affectedTicketKeys: [],
    conflictTicketKeys: [],
    shippedDriftTicketKeys: [],
    blastRadiusScore: 40,
    ...p,
  };
}

function ticket(
  p: Partial<HubTicketSummary> & Pick<HubTicketSummary, 'issueKey' | 'issueSummary' | 'linkedPageIds'>
): HubTicketSummary {
  return {
    projectKey: 'OTO',
    issueStatusName: 'In Progress',
    issueStatusCategory: 'indeterminate',
    linkedSpecCount: p.linkedPageIds.length,
    activeConflictCount: 0,
    driftCount: 0,
    hasShippedDrift: false,
    complianceOutdated: false,
    waivedRuleCount: 0,
    expiredWaiverCount: 0,
    auditLevel: 'AUTO_CQL',
    syncedTarget: 'CUSTOM_FIELD',
    complianceStatus: 'PENDING',
    conflictPageIds: [],
    driftPageIds: [],
    linkedSpecs: [],
    lastSyncedAt: '2026-12-16T10:00:00.000Z',
    ...p,
  };
}

const specs: HubSpecSummary[] = [
  spec({
    pageId: '1003',
    title: 'ADR-003: Webhook Endpoints Must Enforce HMAC & Idempotency',
    pageVersion: 4,
    latestPageVersion: 4,
    mustRules: [
      'verify HMAC-SHA256 signatures on every webhook',
      'reject replayed events older than 5 minutes',
      'accept provider webhooks on a REST route',
    ],
    mustNotRules: ['process the same provider event twice'],
    affectedTicketKeys: ['OTO-1', 'OTO-2', 'OTO-6'],
    conflictTicketKeys: ['OTO-2'],
    blastRadiusScore: 78,
  }),
  spec({
    pageId: '1006',
    title: 'ADR-006: Public Endpoints Must Use GraphQL Only',
    pageVersion: 2,
    latestPageVersion: 2,
    mustRules: ['expose public APIs through GraphQL only'],
    mustNotRules: ['add new public REST routes'],
    affectedTicketKeys: ['OTO-2', 'OTO-5'],
    conflictTicketKeys: ['OTO-2'],
    blastRadiusScore: 64,
  }),
  spec({
    pageId: '2004',
    title: 'BA-004: Subscription Cancellation Audit Trail & Grace Period',
    docType: 'BA_SPEC',
    pageVersion: 2,
    latestPageVersion: 3,
    hasDrift: true,
    mustRules: ['retain cancellation audit entries for 400 days'],
    mustNotRules: ['write customer PII to audit logs'],
    affectedTicketKeys: ['OTO-1', 'OTO-7', 'OTO-9'],
    shippedDriftTicketKeys: ['OTO-9'],
    latestDriftDiff: {
      fromVersion: 2,
      toVersion: 3,
      addedMust: ['retain cancellation audit entries for 400 days'],
      removedMust: ['retain cancellation audit entries for 90 days'],
      addedMustNot: [],
      removedMustNot: [],
      detectedAt: '2026-12-15T09:00:00.000Z',
    },
    blastRadiusScore: 71,
  }),
  spec({
    pageId: '1002',
    title: 'ADR-002: Database Access via Drizzle ORM Repositories',
    pageVersion: 1,
    latestPageVersion: 2,
    hasDrift: true,
    mustRules: ['query PostgreSQL through repository modules'],
    mustNotRules: ['run raw SQL outside a repository module'],
    affectedTicketKeys: ['OTO-3', 'OTO-7', 'OTO-9'],
    latestDriftDiff: {
      fromVersion: 1,
      toVersion: 2,
      addedMust: [],
      removedMust: [],
      addedMustNot: ['run raw SQL outside a repository module'],
      removedMustNot: [],
      detectedAt: '2026-12-14T09:00:00.000Z',
    },
    blastRadiusScore: 58,
  }),
  spec({
    pageId: '1001',
    title: 'ADR-001: Legacy Prisma ORM Usage',
    lifecycleStatus: 'SUPERSEDED',
    supersededByRef: 'ADR-002',
    pageVersion: 3,
    latestPageVersion: 3,
    mustRules: ['use Prisma Client for subscription queries'],
    affectedTicketKeys: ['OTO-3'],
    blastRadiusScore: 12,
  }),
  spec({
    pageId: '1005',
    title: 'ADR-005: API Errors Must Follow RFC 7807 Problem Details',
    mustRules: ['return application/problem+json for 4xx and 5xx'],
    affectedTicketKeys: ['OTO-4', 'OTO-5', 'OTO-8'],
    blastRadiusScore: 42,
  }),
];

const rawTickets: HubTicketSummary[] = [
  ticket({
    issueKey: 'OTO-1',
    issueSummary: 'Process billing subscription cancellation webhooks with audit trail',
    issueStatusName: 'Done',
    issueStatusCategory: 'done',
    linkedPageIds: ['2004', '1003'],
    complianceStatus: 'PASSED',
  }),
  ticket({
    issueKey: 'OTO-2',
    issueSummary: 'Expose public REST webhook gateway endpoint for GraphQL billing clients',
    linkedPageIds: ['1006', '1003'],
    activeConflictCount: 1,
    conflictPageIds: ['1006', '1003'],
  }),
  ticket({
    issueKey: 'OTO-3',
    issueSummary: 'Migrate legacy Prisma Client subscription queries to PostgreSQL Drizzle repositories',
    issueStatusName: 'To Do',
    issueStatusCategory: 'new',
    linkedPageIds: ['1002', '1001'],
    driftCount: 1,
    driftPageIds: ['1002'],
  }),
  ticket({
    issueKey: 'OTO-4',
    issueSummary: 'Standardize 4xx and 5xx error responses with RFC 7807 Problem Details',
    issueStatusName: 'Done',
    issueStatusCategory: 'done',
    linkedPageIds: ['1005'],
    complianceStatus: 'PASSED',
  }),
  ticket({
    issueKey: 'OTO-5',
    issueSummary: 'Add GraphQL schema introspection and RFC 7807 Problem Details for mobile SDK',
    linkedPageIds: ['1006', '1005'],
    waivedRuleCount: 1,
  }),
  ticket({
    issueKey: 'OTO-6',
    issueSummary: 'Build idempotent payment provider webhook handler with HMAC-SHA256 verification',
    issueStatusName: 'In Review',
    linkedPageIds: ['1003'],
    waivedRuleCount: 1,
    expiredWaiverCount: 1,
    complianceStatus: 'PARTIAL',
  }),
  ticket({
    issueKey: 'OTO-7',
    issueSummary: 'Redact customer PII from subscription cancellation audit logs in PostgreSQL',
    linkedPageIds: ['2004', '1002'],
    waivedRuleCount: 1,
    complianceStatus: 'PASSED',
  }),
  ticket({
    issueKey: 'OTO-8',
    issueSummary: 'Implement centralized error middleware with RFC 7807 Problem Details',
    issueStatusName: 'To Do',
    issueStatusCategory: 'new',
    linkedPageIds: ['1005'],
  }),
  ticket({
    issueKey: 'OTO-9',
    issueSummary: 'Ship subscription cancellation grace period and non-PII audit trail repository',
    issueStatusName: 'Done',
    issueStatusCategory: 'done',
    linkedPageIds: ['2004', '1002'],
    driftCount: 1,
    driftPageIds: ['2004'],
    hasShippedDrift: true,
    complianceOutdated: true,
    complianceStatus: 'PASSED',
  }),
];

const tickets: HubTicketSummary[] = rawTickets.map((t) => ({
  ...t,
  linkedSpecs: t.linkedPageIds.map((id) => {
    const s = specs.find((x) => x.pageId === id);
    return {
      pageId: id,
      title: s?.title ?? id,
      docType: s?.docType ?? 'ADR',
      isConflict: t.conflictPageIds.includes(id),
      isOutdated: s?.lifecycleStatus === 'SUPERSEDED' || t.driftPageIds.includes(id),
    };
  }),
}));

export const demoOverview: HubOverviewResponse = {
  projectKeyFilter: 'OTO',
  projects: ['OTO', 'PAY'],
  complianceScore: 82,
  totals: {
    specs: specs.length,
    tickets: tickets.length,
    conflicts: 1,
    driftSpecs: 2,
    shippedDriftTickets: 1,
    waivers: 4,
    expiredWaivers: 1,
    uncoveredHighRiskTickets: 1,
    verifiedTickets: 4,
  },
  specs,
  tickets,
  conflictQueue: [
    {
      id: 'c1',
      issueKey: 'OTO-2',
      projectKey: 'OTO',
      issueSummary: tickets[1].issueSummary,
      severity: 'HIGH',
      detectedBy: 'HEURISTIC',
      summary:
        'ADR-003 requires a REST webhook route, but ADR-006 forbids REST on public endpoints.',
      recommendation: 'Decide which spec wins, or narrow one of the rules.',
      specTitles: [specs[0].title, specs[1].title],
    },
  ],
  shippedDriftQueue: [
    {
      issueKey: 'OTO-9',
      projectKey: 'OTO',
      issueSummary: tickets[8].issueSummary,
      issueStatusName: 'Done',
      issueStatusCategory: 'done',
      complianceStatus: 'PASSED',
      pageId: '2004',
      specTitle: specs[2].title,
      specUrl: specs[2].url,
      fromVersion: 2,
      toVersion: 3,
      addedRules: ['MUST retain cancellation audit entries for 400 days'],
      removedRules: ['MUST retain cancellation audit entries for 90 days'],
      affectedFiles: ['demo-api/src/db/repositories/auditRepo.ts'],
    },
  ],
  expiredWaiverQueue: [
    {
      issueKey: 'OTO-6',
      projectKey: 'OTO',
      issueSummary: tickets[5].issueSummary,
      pageId: '1003',
      docTitle: specs[0].title,
      ruleType: 'MUST',
      ruleText: 'reject replayed events older than 5 minutes',
      reason: 'Provider sandbox replays events for up to 30 minutes during the launch spike.',
      waivedBy: 'Platform lead',
      expiresAt: '2026-12-15T00:00:00.000Z',
      followUpIssueKey: 'OTO-14',
    },
  ],
  waiverHotspots: [
    {
      pageId: '1006',
      docTitle: specs[1].title,
      ruleKey: 'n0',
      ruleType: 'MUST_NOT',
      ruleText: 'add new public REST routes',
      waiverCount: 2,
      expiredCount: 0,
      ticketKeys: ['OTO-5', 'OTO-8'],
    },
    {
      pageId: '1003',
      docTitle: specs[0].title,
      ruleKey: 'm1',
      ruleType: 'MUST',
      ruleText: 'reject replayed events older than 5 minutes',
      waiverCount: 1,
      expiredCount: 1,
      ticketKeys: ['OTO-6'],
    },
  ],
  uncoveredHighRiskTickets: [
    {
      issueKey: 'OTO-12',
      projectKey: 'OTO',
      summary: 'Rotate payment provider API credentials and update webhook secrets',
      statusName: 'To Do',
      statusCategory: 'new',
      matchedRiskKeywords: ['payment', 'credentials', 'webhook secret'],
    },
  ],
  unlinkedSpecs: [
    {
      pageId: '3001',
      title: 'SEC-001: Secrets Rotation Policy',
      spaceKey: 'SEC',
      url: `${BASE}/3001`,
      docType: 'SECURITY',
      lifecycleStatus: 'ACTIVE',
    },
  ],
  ruleStats: {
    activeRulesEnforced: 11,
    waivedRulesCount: 4,
    customRulesCount: 2,
    agentChecksPassed: 21,
  },
  waivers: [
    {
      issueKey: 'OTO-6',
      projectKey: 'OTO',
      pageId: '1003',
      docTitle: specs[0].title,
      ruleKey: 'm1',
      ruleType: 'MUST',
      ruleText: 'reject replayed events older than 5 minutes',
      reason: 'Provider sandbox replays events for up to 30 minutes during the launch spike.',
      waivedBy: 'Platform lead',
      waivedAt: '2026-12-01T00:00:00.000Z',
      expiresAt: '2026-12-15T00:00:00.000Z',
      isExpired: true,
      followUpIssueKey: 'OTO-14',
    },
    {
      issueKey: 'OTO-5',
      projectKey: 'OTO',
      pageId: '1006',
      docTitle: specs[1].title,
      ruleKey: 'n0',
      ruleType: 'MUST_NOT',
      ruleText: 'add new public REST routes',
      reason: 'Mobile SDK health check stays on REST until v3.',
      waivedBy: 'Mobile lead',
      waivedAt: '2026-12-08T00:00:00.000Z',
      expiresAt: '2026-12-26T00:00:00.000Z',
      isExpired: false,
      followUpIssueKey: 'OTO-15',
    },
    {
      issueKey: 'OTO-7',
      projectKey: 'OTO',
      pageId: '2004',
      docTitle: specs[2].title,
      ruleKey: 'm0',
      ruleType: 'MUST',
      ruleText: 'retain cancellation audit entries for 400 days',
      reason: 'Storage policy change lands next sprint.',
      waivedBy: 'Data lead',
      waivedAt: '2026-12-10T00:00:00.000Z',
      expiresAt: '2026-12-29T00:00:00.000Z',
      isExpired: false,
    },
    {
      issueKey: 'OTO-8',
      projectKey: 'OTO',
      pageId: '1006',
      docTitle: specs[1].title,
      ruleKey: 'n0',
      ruleType: 'MUST_NOT',
      ruleText: 'add new public REST routes',
      reason: 'Internal error middleware, not a public endpoint.',
      waivedBy: 'Backend lead',
      waivedAt: '2026-12-04T00:00:00.000Z',
      isExpired: false,
    },
  ],
  complianceReports: [
    {
      issueKey: 'OTO-1',
      projectKey: 'OTO',
      agentName: 'Claude Code',
      overallStatus: 'PASSED',
      passCount: 8,
      failCount: 0,
      waivedCount: 0,
      summary: 'All audit and webhook rules verified.',
      submittedAt: '2026-12-14T12:00:00.000Z',
    },
    {
      issueKey: 'OTO-6',
      projectKey: 'OTO',
      agentName: 'Cursor',
      overallStatus: 'PARTIAL',
      passCount: 4,
      failCount: 1,
      waivedCount: 1,
      summary: 'Replay window check fails while the waiver is expired.',
      submittedAt: '2026-12-10T12:00:00.000Z',
    },
    {
      issueKey: 'OTO-4',
      projectKey: 'OTO',
      agentName: 'Gemini CLI',
      overallStatus: 'PASSED',
      passCount: 3,
      failCount: 0,
      waivedCount: 0,
      summary: 'RFC 7807 responses verified on all handlers.',
      submittedAt: '2026-12-09T12:00:00.000Z',
    },
  ],
};

export function largeOverview(specCount: number, ticketCount: number): HubOverviewResponse {
  const bigSpecs: HubSpecSummary[] = Array.from({ length: specCount }, (_, i) =>
    spec({
      pageId: `9${i}`,
      title: `ADR-${100 + i}: Generated spec ${i}`,
      mustRules: [`rule ${i}.a`, `rule ${i}.b`],
      mustNotRules: [`forbidden ${i}`],
      affectedTicketKeys: [],
      blastRadiusScore: (i * 7) % 100,
    })
  );
  const bigTickets: HubTicketSummary[] = Array.from({ length: ticketCount }, (_, i) => {
    const a = bigSpecs[i % specCount].pageId;
    const b = bigSpecs[(i * 3 + 1) % specCount].pageId;
    return ticket({
      issueKey: `BIG-${i + 1}`,
      issueSummary: `Generated ticket ${i + 1}`,
      linkedPageIds: a === b ? [a] : [a, b],
      activeConflictCount: i % 17 === 0 ? 1 : 0,
      conflictPageIds: i % 17 === 0 ? [a, b] : [],
    });
  });
  const conflicted = bigTickets.filter((t) => t.activeConflictCount > 0);
  const conflictSpecs = new Map<string, string[]>();
  for (const t of conflicted) {
    for (const id of t.conflictPageIds) conflictSpecs.set(id, [...(conflictSpecs.get(id) ?? []), t.issueKey]);
  }
  const specsWithLinks = bigSpecs.map((s) => ({
    ...s,
    affectedTicketKeys: bigTickets.filter((t) => t.linkedPageIds.includes(s.pageId)).map((t) => t.issueKey),
    conflictTicketKeys: conflictSpecs.get(s.pageId) ?? [],
  }));
  return {
    ...demoOverview,
    specs: specsWithLinks,
    tickets: bigTickets,
    conflictQueue: conflicted.map((t) => ({
      id: `big-${t.issueKey}`,
      issueKey: t.issueKey,
      projectKey: 'BIG',
      issueSummary: t.issueSummary,
      severity: 'HIGH' as const,
      detectedBy: 'HEURISTIC' as const,
      summary: 'Two linked specs give contradicting rules.',
      recommendation: 'Decide which spec wins.',
      specTitles: t.conflictPageIds.map((id) => specsWithLinks.find((s) => s.pageId === id)?.title ?? id),
    })),
    shippedDriftQueue: [],
    expiredWaiverQueue: [],
    uncoveredHighRiskTickets: [],
  };
}
