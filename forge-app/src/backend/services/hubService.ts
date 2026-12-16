import { getEffectiveDocRules } from '../../shared/rules';
import type {
  ConfluenceCandidate,
  ConfluenceMacroResponse,
  HubComplianceAuditItem,
  HubConflictTriageItem,
  HubOverviewResponse,
  HubRuleStats,
  HubSpecSummary,
  HubTicketSummary,
  HubUnlinkedSpec,
  HubWaiverAuditItem,
  IssueSpecState,
} from '../../shared/types';
import { classifyDocType, detectLifecycleStatus } from './scoringService';

function hasDocDrift(
  pageVersion?: number,
  latestPageVersion?: number
): boolean {
  return Boolean(
    latestPageVersion && pageVersion && latestPageVersion > pageVersion
  );
}

/**
 * Pure aggregator building the SpecGuard Architect Hub overview from persisted IssueSpecState records.
 */
export function buildHubOverview(
  states: IssueSpecState[],
  projectKeyFilter?: string,
  options?: {
    issueSummaries?: Record<string, string>;
    catalogCandidates?: ConfluenceCandidate[];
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
      hasDrift: boolean;
    }
  >();

  const tickets: HubTicketSummary[] = [];
  const conflictQueue: HubConflictTriageItem[] = [];
  const waivers: HubWaiverAuditItem[] = [];
  const complianceReports: HubComplianceAuditItem[] = [];
  let activeRulesEnforced = 0;
  let waivedRulesCount = 0;
  let customRulesCount = 0;
  let agentChecksPassed = 0;

  for (const state of filteredStates) {
    const issueSummary =
      state.issueSummary ?? options?.issueSummaries?.[state.issueKey];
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

      const docDrift = hasDocDrift(doc.pageVersion, doc.latestPageVersion);
      if (docDrift) {
        driftPageIds.push(doc.pageId);
      }

      const existingEntry = specMap.get(doc.pageId);
      if (!existingEntry) {
        specMap.set(doc.pageId, {
          doc,
          affectedTicketKeys: new Set([state.issueKey]),
          conflictTicketKeys: new Set(
            conflictPageSet.has(doc.pageId) ? [state.issueKey] : []
          ),
          hasDrift: docDrift,
        });
      } else {
        existingEntry.affectedTicketKeys.add(state.issueKey);
        if (conflictPageSet.has(doc.pageId)) {
          existingEntry.conflictTicketKeys.add(state.issueKey);
        }
        if (docDrift) {
          existingEntry.hasDrift = true;
          existingEntry.doc = {
            ...existingEntry.doc,
            latestPageVersion: doc.latestPageVersion,
          };
        }
      }

      const pageWaivers = state.ruleWaivers?.[doc.pageId] ?? [];
      for (const w of pageWaivers) {
        waivers.push({
          issueKey: state.issueKey,
          projectKey: state.projectKey,
          pageId: doc.pageId,
          docTitle: doc.title,
          ruleType: w.ruleType,
          ruleText: w.ruleText,
          reason: w.reason,
          waivedBy: w.waivedByName ?? w.waivedByAccountId,
          waivedAt: w.waivedAt,
        });
      }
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
      linkedSpecCount: state.docs.length,
      activeConflictCount: highConflicts.length,
      driftCount: driftPageIds.length,
      waivedRuleCount,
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
    .map(({ doc, affectedTicketKeys, conflictTicketKeys, hasDrift }) => {
      const affected = Array.from(affectedTicketKeys).sort();
      const conflicted = Array.from(conflictTicketKeys).sort();
      const outdatedBonus =
        doc.lifecycleStatus === 'DEPRECATED' || doc.lifecycleStatus === 'SUPERSEDED'
          ? 20
          : 0;
      const blastRadiusScore =
        affected.length * 10 +
        conflicted.length * 25 +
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
        blastRadiusScore,
      };
    })
    .sort((a, b) => b.blastRadiusScore - a.blastRadiusScore);

  tickets.sort((a, b) => {
    if (b.activeConflictCount !== a.activeConflictCount) {
      return b.activeConflictCount - a.activeConflictCount;
    }
    if (b.driftCount !== a.driftCount) {
      return b.driftCount - a.driftCount;
    }
    return a.issueKey.localeCompare(b.issueKey);
  });

  waivers.sort((a, b) => b.waivedAt.localeCompare(a.waivedAt));
  complianceReports.sort((a, b) => b.submittedAt.localeCompare(a.submittedAt));

  const healthyCount = tickets.filter(
    (t) =>
      t.activeConflictCount === 0 &&
      t.driftCount === 0 &&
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
      waivers: waivers.length,
      verifiedTickets: tickets.filter((t) => t.complianceStatus === 'PASSED').length,
    },
    specs,
    tickets,
    conflictQueue,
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
  states: IssueSpecState[]
): ConfluenceMacroResponse {
  const normalizedId = String(pageId);
  const overview = buildHubOverview(states);
  const spec = overview.specs.find((s) => s.pageId === normalizedId);

  const governedTickets = states
    .filter((s) => s.docs.some((d) => d.pageId === normalizedId))
    .map((s) => {
      const doc = s.docs.find((d) => d.pageId === normalizedId)!;
      const inConflict = s.conflicts.some(
        (c) => c.severity === 'HIGH' && c.pageIds.includes(normalizedId)
      );
      const inDrift = hasDocDrift(doc.pageVersion, doc.latestPageVersion);
      const status: 'CONFLICT' | 'DRIFT' | 'COMPLIANT' = inConflict
        ? 'CONFLICT'
        : inDrift
          ? 'DRIFT'
          : 'COMPLIANT';

      const complianceStatus: 'PASSED' | 'FAILED' | 'PARTIAL' | 'PENDING' =
        s.latestComplianceReport?.overallStatus ?? 'PENDING';

      return {
        issueKey: s.issueKey,
        projectKey: s.projectKey,
        status,
        auditLevel: s.auditLevel,
        complianceStatus,
      };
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
  states: IssueSpecState[]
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
      if (newVersion > knownLatest) {
        changed = true;
        return {
          ...doc,
          latestPageVersion: newVersion,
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
