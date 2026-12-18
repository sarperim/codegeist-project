export type DocType = 'ADR' | 'BA_SPEC' | 'ARCHITECTURE' | 'SECURITY';
export type LifecycleStatus = 'ACTIVE' | 'DEPRECATED' | 'SUPERSEDED' | 'DRAFT';
export type LinkSource = 'AUTO_CQL' | 'ROVO_AUDIT' | 'MANUAL_PIN';
export type SyncedTarget = 'CUSTOM_FIELD' | 'MANAGED_COMMENT' | 'REMOTE_LINKS_ONLY' | 'NONE';
export type AuditLevel = 'AUTO_CQL' | 'ROVO_AUDITED';
export type IssueStatusCategory = 'new' | 'indeterminate' | 'done';

export interface SpecDriftRuleDiff {
  fromVersion: number;
  toVersion: number;
  addedMust: string[];
  removedMust: string[];
  addedMustNot: string[];
  removedMustNot: string[];
  detectedAt: string;
}

export interface ProjectSettings {
  projectKey: string;
  spaces: string[];
  labels: string[];
  agentContextFieldId?: string;
  autoSync: boolean;
  minConfidence: number;
  commentFallback: boolean;
  conflictTerms?: string[];
  gateFailClosed?: boolean;
}

export interface CustomTicketRule {
  id: string;
  ruleType: 'MUST' | 'MUST_NOT';
  text: string;
  enabled: boolean;
}

export interface RuleWaiverRecord {
  ruleKey: string;
  ruleType: 'MUST' | 'MUST_NOT';
  ruleText: string;
  reason: string;
  waivedByAccountId: string;
  waivedByName?: string;
  waivedAt: string;
  expiresAt?: string;
  followUpIssueKey?: string;
}

export interface ComplianceCheckResult {
  ruleText: string;
  status: 'PASS' | 'FAIL' | 'WAIVED';
  evidence: string;
}

export interface ComplianceReport {
  agentName: string;
  submittedAt: string;
  summary: string;
  overallStatus: 'PASSED' | 'FAILED' | 'PARTIAL';
  passCount: number;
  failCount: number;
  waivedCount: number;
  checks: ComplianceCheckResult[];
  verifiedSpecVersions?: Record<string, number>;
}

export interface MatchedDocResult {
  pageId: string;
  title: string;
  spaceKey: string;
  url: string;
  docType: DocType;
  lifecycleStatus: LifecycleStatus;
  supersededByRef?: string;
  confidence: number;
  source: LinkSource;
  rationale: string;
  mustRules: string[];
  mustNotRules: string[];
  verificationChecks: string[];
  pageVersion?: number;
  latestPageVersion?: number;
  driftDiff?: SpecDriftRuleDiff;
  truncatedRuleCount?: number;
  sourceChars?: number;
}

export interface ConflictAlert {
  id: string;
  severity: 'HIGH' | 'MEDIUM';
  pageIds: string[];
  summary: string;
  recommendation: string;
  detectedBy: 'HEURISTIC' | 'ROVO';
  conflictingRuleKeys?: Record<string, string[]>;
}

export interface IssueSpecState {
  issueKey: string;
  projectKey: string;
  issueSummary?: string;
  issueStatusName?: string;
  issueStatusCategory?: IssueStatusCategory;
  docs: MatchedDocResult[];
  conflicts: ConflictAlert[];
  resolvedConflictIds?: string[];
  pinnedPageIds: string[];
  removedPageIds: string[];
  disabledRules?: Record<string, string[]>;
  ruleWaivers?: Record<string, RuleWaiverRecord[]>;
  customRules?: CustomTicketRule[];
  latestComplianceReport?: ComplianceReport;
  sourceHash: string;
  managedCommentId?: string;
  syncedTarget: SyncedTarget;
  auditLevel: AuditLevel;
  lastSyncedAt?: string;
  lastError?: string;
}

export interface ConfluenceCandidate {
  pageId: string;
  title: string;
  spaceKey: string;
  url: string;
  labels: string[];
  plainText: string;
  pageVersion?: number;
}

export interface JiraIssueData {
  issueKey: string;
  projectKey: string;
  summary: string;
  descriptionText: string;
  labels: string[];
  components: string[];
  statusName?: string;
  statusCategory?: IssueStatusCategory;
}

export interface McpTokenTelemetry {
  activeSpecCount: number;
  activeRuleCount: number;
  estimatedContextTokens: number;
  estimatedFullDocsTokens: number;
  compressionRatioPercent: number;
}

export interface McpGuardrailsResponse {
  issueKey: string;
  auditLevel: AuditLevel;
  activeSpecs: Array<{
    pageId: string;
    title: string;
    docType: DocType;
    url: string;
    confidence: number;
    mustRules: string[];
    mustNotRules: string[];
    truncatedRuleCount?: number;
  }>;
  customRules: Array<{
    id: string;
    ruleType: 'MUST' | 'MUST_NOT';
    text: string;
  }>;
  waivedRules: Array<{
    pageId: string;
    docTitle: string;
    ruleType: 'MUST' | 'MUST_NOT';
    text: string;
    reason?: string;
    waivedBy?: string;
    waivedAt?: string;
    expiresAt?: string;
    isExpired?: boolean;
    followUpIssueKey?: string;
  }>;
  latestComplianceReport?: ComplianceReport;
  staleSpecs: Array<{
    pageId: string;
    title: string;
    linkedVersion: number;
    latestVersion: number;
    driftDiff?: SpecDriftRuleDiff;
  }>;
  issueStatusCategory?: IssueStatusCategory;
  shippedDriftDetected?: boolean;
  complianceReportOutdated?: boolean;
  expiredWaiverCount?: number;
  warnings: Array<{
    pageId: string;
    title: string;
    lifecycleStatus: LifecycleStatus;
    supersededByRef?: string;
  }>;
  conflicts: ConflictAlert[];
  telemetry?: McpTokenTelemetry;
  instruction: string;
}

export interface McpSearchSpecsResponse {
  projectKey: string;
  query: string;
  results: Array<{
    pageId: string;
    title: string;
    docType: DocType;
    lifecycleStatus: LifecycleStatus;
    confidence: number;
    url: string;
    mustRules: string[];
    mustNotRules: string[];
  }>;
}

export interface McpChecklistResponse {
  issueKey: string;
  hasBlockingConflicts: boolean;
  conflicts: ConflictAlert[];
  checklist: Array<{
    id: string;
    pageId: string;
    docTitle: string;
    ruleType: 'MUST' | 'MUST_NOT';
    requirement: string;
  }>;
}

export interface PanelStateResponse {
  state: IssueSpecState;
  settings: ProjectSettings;
  agentContextPreview: string;
}

export interface SearchDocsResponse {
  candidates: Array<{
    pageId: string;
    title: string;
    spaceKey: string;
    url: string;
    docType: DocType;
    lifecycleStatus: LifecycleStatus;
    labels: string[];
  }>;
}

export interface SettingsPageDataResponse {
  settings: ProjectSettings;
  spaces: Array<{ key: string; name: string }>;
  textFields: Array<{ id: string; name: string }>;
}

export interface CreateFieldResponse {
  fieldId: string;
  fieldName: string;
  settings: ProjectSettings;
}

export interface SeedDemoDocsResponse {
  spaceKey: string;
  created: string[];
  skipped: string[];
  settings: ProjectSettings;
}

export interface SeedDemoTicketResult {
  key: string;
  summary: string;
  scenario: string;
}

export interface SeedDemoTicketsResponse {
  projectKey: string;
  created: SeedDemoTicketResult[];
  skipped: SeedDemoTicketResult[];
}

export interface McpSubmitComplianceResponse {
  issueKey: string;
  report: ComplianceReport;
  syncedTarget: SyncedTarget;
}

export interface HubSpecSummary {
  pageId: string;
  title: string;
  spaceKey: string;
  url: string;
  docType: DocType;
  lifecycleStatus: LifecycleStatus;
  supersededByRef?: string;
  mustRules: string[];
  mustNotRules: string[];
  pageVersion?: number;
  latestPageVersion?: number;
  hasDrift: boolean;
  affectedTicketKeys: string[];
  conflictTicketKeys: string[];
  shippedDriftTicketKeys: string[];
  latestDriftDiff?: SpecDriftRuleDiff;
  blastRadiusScore: number;
}

export interface HubTicketSummary {
  issueKey: string;
  projectKey: string;
  issueSummary?: string;
  issueStatusName?: string;
  issueStatusCategory?: IssueStatusCategory;
  linkedSpecCount: number;
  activeConflictCount: number;
  driftCount: number;
  hasShippedDrift: boolean;
  complianceOutdated: boolean;
  waivedRuleCount: number;
  expiredWaiverCount: number;
  auditLevel: AuditLevel;
  syncedTarget: SyncedTarget;
  complianceStatus: 'PASSED' | 'FAILED' | 'PARTIAL' | 'PENDING';
  linkedPageIds: string[];
  conflictPageIds: string[];
  driftPageIds: string[];
  linkedSpecs: Array<{
    pageId: string;
    title: string;
    docType: DocType;
    isConflict: boolean;
    isOutdated: boolean;
  }>;
  lastSyncedAt?: string;
}

export interface HubShippedDriftItem {
  issueKey: string;
  projectKey: string;
  issueSummary?: string;
  issueStatusName?: string;
  issueStatusCategory?: IssueStatusCategory;
  complianceStatus: 'PASSED' | 'FAILED' | 'PARTIAL' | 'PENDING';
  pageId: string;
  specTitle: string;
  specUrl: string;
  fromVersion: number;
  toVersion: number;
  addedRules: string[];
  removedRules: string[];
  affectedFiles: string[];
}

export interface HubConflictTriageItem {
  id: string;
  issueKey: string;
  projectKey: string;
  issueSummary?: string;
  severity: 'HIGH' | 'MEDIUM';
  detectedBy: 'HEURISTIC' | 'ROVO';
  summary: string;
  recommendation: string;
  specTitles: string[];
}

export interface HubUnlinkedSpec {
  pageId: string;
  title: string;
  spaceKey: string;
  url: string;
  docType: DocType;
  lifecycleStatus: LifecycleStatus;
}

export interface HubRuleStats {
  activeRulesEnforced: number;
  waivedRulesCount: number;
  customRulesCount: number;
  agentChecksPassed: number;
}

export interface HubWaiverAuditItem {
  issueKey: string;
  projectKey: string;
  pageId: string;
  docTitle: string;
  ruleKey: string;
  ruleType: 'MUST' | 'MUST_NOT';
  ruleText: string;
  reason: string;
  waivedBy: string;
  waivedAt: string;
  expiresAt?: string;
  isExpired: boolean;
  followUpIssueKey?: string;
}

export interface HubWaiverHotspot {
  pageId: string;
  docTitle: string;
  ruleKey: string;
  ruleType: 'MUST' | 'MUST_NOT';
  ruleText: string;
  waiverCount: number;
  expiredCount: number;
  ticketKeys: string[];
}

export interface HubExpiredWaiverItem {
  issueKey: string;
  projectKey: string;
  issueSummary?: string;
  pageId: string;
  docTitle: string;
  ruleType: 'MUST' | 'MUST_NOT';
  ruleText: string;
  reason: string;
  waivedBy: string;
  expiresAt: string;
  followUpIssueKey?: string;
}

export interface HubUncoveredRiskTicket {
  issueKey: string;
  projectKey: string;
  summary: string;
  statusName?: string;
  statusCategory?: IssueStatusCategory;
  matchedRiskKeywords: string[];
}

export interface MigrateSupersedeResponse {
  oldPageId: string;
  newPageId: string;
  newPageTitle: string;
  migratedTicketKeys: string[];
  skippedTicketKeys: string[];
}

export type SpecGuardJqlStatus =
  | 'CONFLICT'
  | 'SHIPPED_DRIFT'
  | 'EXPIRED_WAIVER'
  | 'DRIFT'
  | 'VERIFIED'
  | 'COMPLIANT'
  | 'UNGOVERNED';

export interface SpecGuardEntityProperty {
  status: SpecGuardJqlStatus;
  conflictCount: number;
  driftCount: number;
  waiverCount: number;
  expiredWaiverCount: number;
  agentVerified: 'PASSED' | 'FAILED' | 'PARTIAL' | 'PENDING';
  nextWaiverExpiry?: string;
}

export interface HubComplianceAuditItem {
  issueKey: string;
  projectKey: string;
  agentName: string;
  overallStatus: 'PASSED' | 'FAILED' | 'PARTIAL';
  passCount: number;
  failCount: number;
  waivedCount: number;
  summary: string;
  submittedAt: string;
}

export interface HubOverviewResponse {
  projectKeyFilter?: string;
  projects: string[];
  complianceScore: number;
  totals: {
    specs: number;
    tickets: number;
    conflicts: number;
    driftSpecs: number;
    shippedDriftTickets: number;
    waivers: number;
    expiredWaivers: number;
    uncoveredHighRiskTickets: number;
    verifiedTickets: number;
  };
  specs: HubSpecSummary[];
  tickets: HubTicketSummary[];
  conflictQueue: HubConflictTriageItem[];
  shippedDriftQueue: HubShippedDriftItem[];
  expiredWaiverQueue: HubExpiredWaiverItem[];
  waiverHotspots: HubWaiverHotspot[];
  uncoveredHighRiskTickets: HubUncoveredRiskTicket[];
  unlinkedSpecs: HubUnlinkedSpec[];
  ruleStats: HubRuleStats;
  waivers: HubWaiverAuditItem[];
  complianceReports: HubComplianceAuditItem[];
  resyncProgress?: {
    processed: number;
    total: number;
    remaining: number;
    nextOffset: number;
  };
}

export interface ConfluenceMacroResponse {
  pageId: string;
  spec?: HubSpecSummary;
  governedTickets: Array<{
    issueKey: string;
    projectKey: string;
    status: 'CONFLICT' | 'SHIPPED_DRIFT' | 'DRIFT' | 'COMPLIANT';
    issueStatusName?: string;
    issueStatusCategory?: IssueStatusCategory;
    addedRuleCount?: number;
    removedRuleCount?: number;
    auditLevel: AuditLevel;
    complianceStatus: 'PASSED' | 'FAILED' | 'PARTIAL' | 'PENDING';
  }>;
}

export interface CreateRemediationResponse {
  createdKey: string;
  summary: string;
}
