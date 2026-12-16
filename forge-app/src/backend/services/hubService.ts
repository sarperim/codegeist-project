import {
  computeSpecDriftDiff,
  detectHighRiskKeywords,
  getEffectiveDocRules,
  getExpiredWaivers,
  hasDocDrift,
  hasRuleLevelChanges,
  isComplianceReportOutdated,
  isTicketImplemented,
  isWaiverExpired,
} from '../../shared/rules';
import type {
  ConfluenceCandidate,
  ConfluenceMacroResponse,
  HubComplianceAuditItem,
  HubConflictTriageItem,
  HubExpiredWaiverItem,
  HubOverviewResponse,
  HubRuleStats,
  HubShippedDriftItem,
  HubSpecSummary,
  HubTicketSummary,
  HubUncoveredRiskTicket,
  HubUnlinkedSpec,
  HubWaiverAuditItem,
  HubWaiverHotspot,
  IssueSpecState,
  IssueStatusCategory,
  SpecDriftRuleDiff,
} from '../../shared/types';
import { classifyDocType, detectLifecycleStatus } from './scoringService';

function extractAffectedFiles(state: IssueSpecState): string[] {
  if (!state.latestComplianceReport?.checks) {
    return [];
  }
  const seen = new Set<string>();
  for (const check of state.latestComplianceReport.checks) {
    const ev = check.evidence?.trim();
    if (ev && !seen.has(ev)) {
      seen.add(ev);
      if (seen.size >= 5) break;
    }
  }
  return Array.from(seen);
}

function formatDiffRuleLists(diff?: SpecDriftRuleDiff): {
  addedRules: string[];
  removedRules: string[];
} {
  if (!diff) {
    return { addedRules: [], removedRules: [] };
  }
  return {
    addedRules: [
      ...diff.addedMust.map((r) => `MUST: ${r}`),
      ...diff.addedMustNot.map((r) => `MUST NOT: ${r}`),
    ],
    removedRules: [
      ...diff.removedMust.map((r) => `MUST: ${r}`),
      ...diff.removedMustNot.map((r) => `MUST NOT: ${r}`),
    ],
  };
}

/**
 * Pure aggregator building the SpecGuard Architect Hub overview from persisted IssueSpecState records.
 */
export function buildHubOverview(
  states: IssueSpecState[],
  projectKeyFilter?: string,
  options?: {
    issueSummaries?: Record<string, string>;
    issueMetadata?: Record<
      string,
      { summary?: string; statusName?: string; statusCategory?: IssueStatusCategory }
    >;
    catalogCandidates?: ConfluenceCandidate[];
    recentProjectIssues?: Array<{
      issueKey: string;
      projectKey: string;
      summary: string;
      descriptionText: string;
      statusName?: string;
      statusCategory?: IssueStatusCategory;
    }>;
    nowIso?: string;
  }
): HubOverviewResponse {
  const normalizedFilter = projectKeyFilter?.trim().toUpperCase() || undefined;
  const projects = Array.from(
    new Set(states.map((s) => s.projectKey.toUpperCase()).filter(Boolean))
  ).sort();

  const filteredStates = normalizedFilter
    ? states.filter((s) => s.projectKey.toUpperCase() === normalizedFilter)
    : states;

  const specMap = new Map<
    string,
    {
      doc: IssueSpecState['docs'][number];
      affectedTicketKeys: Set<string>;
      conflictTicketKeys: Set<string>;
      shippedDriftTicketKeys: Set<string>;
      latestDriftDiff?: SpecDriftRuleDiff;
      hasDrift: boolean;
    }
  >();

  const nowIso = options?.nowIso ?? new Date().toISOString();
  const tickets: HubTicketSummary[] = [];
  const conflictQueue: HubConflictTriageItem[] = [];
  const shippedDriftQueue: HubShippedDriftItem[] = [];
  const expiredWaiverQueue: HubExpiredWaiverItem[] = [];
  const waivers: HubWaiverAuditItem[] = [];
  const complianceReports: HubComplianceAuditItem[] = [];
  const hotspotMap = new Map<
    string,
    {
      pageId: string;
      docTitle: string;
      ruleKey: string;
      ruleType: 'MUST' | 'MUST_NOT';
      ruleText: string;
      ticketKeys: Set<string>;
      expiredCount: number;
    }
  >();
  let activeRulesEnforced = 0;
  let waivedRulesCount = 0;
  let customRulesCount = 0;
  let agentChecksPassed = 0;

  for (const state of filteredStates) {
    const meta = options?.issueMetadata?.[state.issueKey];
    const issueSummary =
      meta?.summary ?? state.issueSummary ?? options?.issueSummaries?.[state.issueKey];
    const issueStatusName = meta?.statusName ?? state.issueStatusName;
    const issueStatusCategory = meta?.statusCategory ?? state.issueStatusCategory;
    const implemented = isTicketImplemented({
      issueStatusCategory,
      latestComplianceReport: state.latestComplianceReport,
    });
    const complianceOutdated = isComplianceReportOutdated(state);
    const affectedFiles = extractAffectedFiles(state);

    const highConflicts = state.conflicts.filter((c) => c.severity === 'HIGH');
    const conflictPageIds = Array.from(
      new Set(highConflicts.flatMap((c) => c.pageIds))
    );
    const conflictPageSet = new Set(conflictPageIds);
    const driftPageIds: string[] = [];
    let waivedRuleCount = 0;
    const docTitlesById = new Map(state.docs.map((d) => [d.pageId, d.title]));

    const enabledCustom = (state.customRules ?? []).filter((r) => r.enabled);
    customRulesCount += enabledCustom.length;
    activeRulesEnforced += enabledCustom.length;

    for (const doc of state.docs) {
      const eff = getEffectiveDocRules(doc, state.disabledRules);
      const docWaived = eff.waivedMust.length + eff.waivedMustNot.length;
      waivedRuleCount += docWaived;
      waivedRulesCount += docWaived;

      if (doc.lifecycleStatus === 'ACTIVE' || doc.lifecycleStatus === 'DRAFT') {
        activeRulesEnforced += eff.activeMust.length + eff.activeMustNot.length;
      }

      const docDrift = hasDocDrift(doc);
      const isShippedDriftForDoc = docDrift && implemented;
      if (docDrift) {
        driftPageIds.push(doc.pageId);
        if (isShippedDriftForDoc) {
          const { addedRules, removedRules } = formatDiffRuleLists(doc.driftDiff);
          shippedDriftQueue.push({
            issueKey: state.issueKey,
            projectKey: state.projectKey,
            issueSummary,
            issueStatusName,
            issueStatusCategory,
            complianceStatus: state.latestComplianceReport?.overallStatus ?? 'PENDING',
            pageId: doc.pageId,
            specTitle: doc.title,
            specUrl: doc.url,
            fromVersion: doc.driftDiff?.fromVersion ?? doc.pageVersion ?? 1,
            toVersion: doc.driftDiff?.toVersion ?? doc.latestPageVersion ?? 2,
            addedRules,
            removedRules,
            affectedFiles,
          });
        }
      }

      const existingEntry = specMap.get(doc.pageId);
      if (!existingEntry) {
        specMap.set(doc.pageId, {
          doc,
          affectedTicketKeys: new Set([state.issueKey]),
          conflictTicketKeys: new Set(
            conflictPageSet.has(doc.pageId) ? [state.issueKey] : []
          ),
          shippedDriftTicketKeys: new Set(
            isShippedDriftForDoc ? [state.issueKey] : []
          ),
          latestDriftDiff: doc.driftDiff,
          hasDrift: docDrift,
        });
      } else {
        existingEntry.affectedTicketKeys.add(state.issueKey);
        if (conflictPageSet.has(doc.pageId)) {
          existingEntry.conflictTicketKeys.add(state.issueKey);
        }
        if (isShippedDriftForDoc) {
          existingEntry.shippedDriftTicketKeys.add(state.issueKey);
        }
        if (docDrift) {
          existingEntry.hasDrift = true;
          existingEntry.doc = {
            ...existingEntry.doc,
            latestPageVersion: doc.latestPageVersion,
          };
          if (doc.driftDiff && (!existingEntry.latestDriftDiff || hasRuleLevelChanges(doc.driftDiff))) {
            existingEntry.latestDriftDiff = doc.driftDiff;
          }
        }
      }

      const pageWaivers = state.ruleWaivers?.[doc.pageId] ?? [];
      const disabledForDoc = new Set(state.disabledRules?.[doc.pageId] ?? []);
      for (const w of pageWaivers) {
        const isActiveWaiver = disabledForDoc.has(w.ruleKey);
        const expired = isActiveWaiver && isWaiverExpired(w, nowIso);
        const actor = w.waivedByName ?? w.waivedByAccountId;
        waivers.push({
          issueKey: state.issueKey,
          projectKey: state.projectKey,
          pageId: doc.pageId,
          docTitle: doc.title,
          ruleKey: w.ruleKey,
          ruleType: w.ruleType,
          ruleText: w.ruleText,
          reason: w.reason,
          waivedBy: actor,
          waivedAt: w.waivedAt,
          expiresAt: w.expiresAt,
          isExpired: expired,
          followUpIssueKey: w.followUpIssueKey,
        });

        if (isActiveWaiver) {
          const hotspotKey = `${doc.pageId}::${w.ruleKey}`;
          const existingHotspot = hotspotMap.get(hotspotKey);
          if (!existingHotspot) {
            hotspotMap.set(hotspotKey, {
              pageId: doc.pageId,
              docTitle: doc.title,
              ruleKey: w.ruleKey,
              ruleType: w.ruleType,
              ruleText: w.ruleText,
              ticketKeys: new Set([state.issueKey]),
              expiredCount: expired ? 1 : 0,
            });
          } else {
            existingHotspot.ticketKeys.add(state.issueKey);
            if (expired) {
              existingHotspot.expiredCount += 1;
            }
          }
        }
      }
    }

    const expiredForTicket = getExpiredWaivers(state, nowIso);
    for (const ew of expiredForTicket) {
      expiredWaiverQueue.push({
        issueKey: state.issueKey,
        projectKey: state.projectKey,
        issueSummary,
        pageId: ew.pageId,
        docTitle: ew.docTitle,
        ruleType: ew.waiver.ruleType,
        ruleText: ew.waiver.ruleText,
        reason: ew.waiver.reason,
        waivedBy: ew.waiver.waivedByName ?? ew.waiver.waivedByAccountId,
        expiresAt: ew.waiver.expiresAt!.slice(0, 10),
        followUpIssueKey: ew.waiver.followUpIssueKey,
      });
    }

    for (const alert of highConflicts) {
      conflictQueue.push({
        id: alert.id,
        issueKey: state.issueKey,
        projectKey: state.projectKey,
        issueSummary,
        severity: alert.severity,
        detectedBy: alert.detectedBy,
        summary: alert.summary,
        recommendation: alert.recommendation,
        specTitles: alert.pageIds.map(
          (pid) => docTitlesById.get(pid) ?? `Page ${pid}`
        ),
      });
    }

    if (state.latestComplianceReport) {
      const rep = state.latestComplianceReport;
      agentChecksPassed += rep.passCount;
      complianceReports.push({
        issueKey: state.issueKey,
        projectKey: state.projectKey,
        agentName: rep.agentName,
        overallStatus: rep.overallStatus,
        passCount: rep.passCount,
        failCount: rep.failCount,
        waivedCount: rep.waivedCount,
        summary: rep.summary,
        submittedAt: rep.submittedAt,
      });
    }

    tickets.push({
      issueKey: state.issueKey,
      projectKey: state.projectKey,
      issueSummary,
      issueStatusName,
      issueStatusCategory,
      linkedSpecCount: state.docs.length,
      activeConflictCount: highConflicts.length,
      driftCount: driftPageIds.length,
      hasShippedDrift: driftPageIds.length > 0 && implemented,
      complianceOutdated,
      waivedRuleCount,
      expiredWaiverCount: expiredForTicket.length,
      auditLevel: state.auditLevel,
      syncedTarget: state.syncedTarget,
      complianceStatus: state.latestComplianceReport?.overallStatus ?? 'PENDING',
      linkedPageIds: state.docs.map((d) => d.pageId),
      conflictPageIds,
      driftPageIds,
      linkedSpecs: state.docs.map((d) => ({
        pageId: d.pageId,
        title: d.title,
        docType: d.docType,
        isConflict: conflictPageSet.has(d.pageId),
        isOutdated:
          d.lifecycleStatus === 'DEPRECATED' || d.lifecycleStatus === 'SUPERSEDED',
      })),
      lastSyncedAt: state.lastSyncedAt,
    });
  }

  const specs: HubSpecSummary[] = Array.from(specMap.values())
    .map(
      ({
        doc,
        affectedTicketKeys,
        conflictTicketKeys,
        shippedDriftTicketKeys,
        latestDriftDiff,
        hasDrift,
      }) => {
        const affected = Array.from(affectedTicketKeys).sort();
        const conflicted = Array.from(conflictTicketKeys).sort();
        const shippedDrift = Array.from(shippedDriftTicketKeys).sort();
        const outdatedBonus =
          doc.lifecycleStatus === 'DEPRECATED' || doc.lifecycleStatus === 'SUPERSEDED'
            ? 20
            : 0;
        const blastRadiusScore =
          affected.length * 10 +
          conflicted.length * 25 +
          shippedDrift.length * 25 +
          (hasDrift ? 15 : 0) +
          outdatedBonus;

        return {
          pageId: doc.pageId,
          title: doc.title,
          spaceKey: doc.spaceKey,
          url: doc.url,
          docType: doc.docType,
          lifecycleStatus: doc.lifecycleStatus,
          supersededByRef: doc.supersededByRef,
          mustRules: doc.mustRules,
          mustNotRules: doc.mustNotRules,
          pageVersion: doc.pageVersion,
          latestPageVersion: doc.latestPageVersion,
          hasDrift,
          affectedTicketKeys: affected,
          conflictTicketKeys: conflicted,
          shippedDriftTicketKeys: shippedDrift,
          latestDriftDiff,
          blastRadiusScore,
        };
      }
    )
    .sort((a, b) => b.blastRadiusScore - a.blastRadiusScore);

  tickets.sort((a, b) => {
    if (a.hasShippedDrift !== b.hasShippedDrift) {
      return a.hasShippedDrift ? -1 : 1;
    }
    if (b.activeConflictCount !== a.activeConflictCount) {
      return b.activeConflictCount - a.activeConflictCount;
    }
    if (b.expiredWaiverCount !== a.expiredWaiverCount) {
      return b.expiredWaiverCount - a.expiredWaiverCount;
    }
    if (b.driftCount !== a.driftCount) {
      return b.driftCount - a.driftCount;
    }
    return a.issueKey.localeCompare(b.issueKey);
  });

  waivers.sort((a, b) => b.waivedAt.localeCompare(a.waivedAt));
  complianceReports.sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));

  const waiverHotspots: HubWaiverHotspot[] = Array.from(hotspotMap.values())
    .filter((h) => h.ticketKeys.size >= 2)
    .map((h) => ({
      pageId: h.pageId,
      docTitle: h.docTitle,
      ruleKey: h.ruleKey,
      ruleType: h.ruleType,
      ruleText: h.ruleText,
      waiverCount: h.ticketKeys.size,
      expiredCount: h.expiredCount,
      ticketKeys: Array.from(h.ticketKeys).sort(),
    }))
    .sort((a, b) => b.waiverCount - a.waiverCount);

  const statesByKey = new Map(states.map((s) => [s.issueKey.toUpperCase(), s]));
  const uncoveredHighRiskTickets: HubUncoveredRiskTicket[] = (
    options?.recentProjectIssues ?? []
  )
    .filter((issue) => {
      if (normalizedFilter && issue.projectKey.toUpperCase() !== normalizedFilter) {
        return false;
      }
      const existing = statesByKey.get(issue.issueKey.toUpperCase());
      return !existing || existing.docs.length === 0;
    })
    .map((issue) => ({
      issueKey: issue.issueKey,
      projectKey: issue.projectKey,
      summary: issue.summary,
      statusName: issue.statusName,
      statusCategory: issue.statusCategory,
      matchedRiskKeywords: detectHighRiskKeywords(
        `${issue.summary}\n${issue.descriptionText}`
      ),
    }))
    .filter((item) => item.matchedRiskKeywords.length > 0);

  const healthyCount = tickets.filter(
    (t) =>
      t.activeConflictCount === 0 &&
      t.driftCount === 0 &&
      t.expiredWaiverCount === 0 &&
      t.complianceStatus !== 'FAILED'
  ).length;
  const complianceScore =
    tickets.length === 0 ? 100 : Math.round((healthyCount / tickets.length) * 100);

  const unlinkedSpecs: HubUnlinkedSpec[] = (options?.catalogCandidates ?? [])
    .filter((c) => !specMap.has(c.pageId))
    .map((c) => ({
      pageId: c.pageId,
      title: c.title,
      spaceKey: c.spaceKey,
      url: c.url,
      docType: classifyDocType(c.title, c.labels),
      lifecycleStatus: detectLifecycleStatus(c.title, c.labels, c.plainText).status,
    }));

  const ruleStats: HubRuleStats = {
    activeRulesEnforced,
    waivedRulesCount,
    customRulesCount,
    agentChecksPassed,
  };

  return {
    projectKeyFilter: normalizedFilter,
    projects,
    complianceScore,
    totals: {
      specs: specs.length,
      tickets: tickets.length,
      conflicts: tickets.reduce((acc, t) => acc + t.activeConflictCount, 0),
      driftSpecs: specs.filter((s) => s.hasDrift).length,
      shippedDriftTickets: tickets.filter((t) => t.hasShippedDrift).length,
      waivers: waivers.length,
      expiredWaivers: expiredWaiverQueue.length,
      uncoveredHighRiskTickets: uncoveredHighRiskTickets.length,
      verifiedTickets: tickets.filter((t) => t.complianceStatus === 'PASSED').length,
    },
    specs,
    tickets,
    conflictQueue,
    shippedDriftQueue,
    expiredWaiverQueue,
    waiverHotspots,
    uncoveredHighRiskTickets,
    unlinkedSpecs,
    ruleStats,
    waivers,
    complianceReports,
  };
}

/**
 * Pure aggregator for the Confluence Live Status Macro on a single Confluence pageId.
 */
export function buildConfluenceMacroStatus(
  pageId: string,
  states: IssueSpecState[],
  issueMetadata?: Record<
    string,
    { summary?: string; statusName?: string; statusCategory?: IssueStatusCategory }
  >
): ConfluenceMacroResponse {
  const normalizedId = String(pageId);
  const overview = buildHubOverview(states, undefined, { issueMetadata });
  const spec = overview.specs.find((s) => s.pageId === normalizedId);

  const governedTickets = states
    .filter((s) => s.docs.some((d) => d.pageId === normalizedId))
    .map((s) => {
      const doc = s.docs.find((d) => d.pageId === normalizedId)!;
      const meta = issueMetadata?.[s.issueKey];
      const issueStatusName = meta?.statusName ?? s.issueStatusName;
      const issueStatusCategory = meta?.statusCategory ?? s.issueStatusCategory;
      const implemented = isTicketImplemented({
        issueStatusCategory,
        latestComplianceReport: s.latestComplianceReport,
      });

      const inConflict = s.conflicts.some(
        (c) => c.severity === 'HIGH' && c.pageIds.includes(normalizedId)
      );
      const inDrift = hasDocDrift(doc);
      const status: 'CONFLICT' | 'SHIPPED_DRIFT' | 'DRIFT' | 'COMPLIANT' = inConflict
        ? 'CONFLICT'
        : inDrift && implemented
          ? 'SHIPPED_DRIFT'
          : inDrift
            ? 'DRIFT'
            : 'COMPLIANT';

      const complianceStatus: 'PASSED' | 'FAILED' | 'PARTIAL' | 'PENDING' =
        s.latestComplianceReport?.overallStatus ?? 'PENDING';

      const entry: ConfluenceMacroResponse['governedTickets'][number] = {
        issueKey: s.issueKey,
        projectKey: s.projectKey,
        status,
        auditLevel: s.auditLevel,
        complianceStatus,
      };
      if (issueStatusName) entry.issueStatusName = issueStatusName;
      if (issueStatusCategory) entry.issueStatusCategory = issueStatusCategory;
      if (doc.driftDiff) {
        entry.addedRuleCount =
          doc.driftDiff.addedMust.length + doc.driftDiff.addedMustNot.length;
        entry.removedRuleCount =
          doc.driftDiff.removedMust.length + doc.driftDiff.removedMustNot.length;
      }
      return entry;
    })
    .sort((a, b) => a.issueKey.localeCompare(b.issueKey));

  return {
    pageId: normalizedId,
    spec,
    governedTickets,
  };
}

/**
 * Returns only the IssueSpecState records whose linked Confluence pageId has a newer version.
 */
export function markPageDriftAcrossStates(
  pageId: string,
  newVersion: number,
  states: IssueSpecState[],
  updatedRules?: { mustRules: string[]; mustNotRules: string[] }
): IssueSpecState[] {
  if (!pageId || !Number.isFinite(newVersion) || newVersion <= 0) {
    return [];
  }
  const normalizedId = String(pageId);
  const updated: IssueSpecState[] = [];

  for (const state of states) {
    let changed = false;
    const docs = state.docs.map((doc) => {
      if (doc.pageId !== normalizedId) {
        return doc;
      }
      const knownLatest = doc.latestPageVersion ?? doc.pageVersion ?? 0;
      const versionAdvanced = newVersion > knownLatest;
      const needsDiff =
        Boolean(updatedRules) &&
        newVersion > (doc.pageVersion ?? 0) &&
        doc.driftDiff?.toVersion !== newVersion;

      if (versionAdvanced || needsDiff) {
        changed = true;
        return {
          ...doc,
          latestPageVersion: Math.max(knownLatest, newVersion),
          driftDiff: updatedRules
            ? computeSpecDriftDiff(doc, updatedRules, newVersion)
            : doc.driftDiff,
        };
      }
      return doc;
    });

    if (changed) {
      updated.push({
        ...state,
        docs,
      });
    }
  }

  return updated;
}
