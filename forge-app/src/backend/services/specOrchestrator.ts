import { randomUUID } from 'node:crypto';
import {
  MAX_CHECKS_PER_DOC,
  MAX_RULE_LENGTH,
  MAX_RULES_PER_DOC,
  SPECGUARD_ISSUE_PROPERTY_KEY,
} from '../../shared/constants';
import {
  addDaysIsoDate,
  buildSpecGuardEntityProperty,
  computeSpecDriftDiff,
  hasDocDrift,
  makeRuleKey,
} from '../../shared/rules';
import type {
  ComplianceCheckResult,
  ComplianceReport,
  ConflictAlert,
  CreateRemediationResponse,
  CustomTicketRule,
  IssueSpecState,
  MatchedDocResult,
  MigrateSupersedeResponse,
  ProjectSettings,
  RuleWaiverRecord,
} from '../../shared/types';
import { detectConflicts } from './conflictService';
import {
  findReplacementPage,
  getLatestPageVersions,
  getPageById,
  searchCandidatePages,
  stripConfluenceHtml,
} from './confluenceService';
import { DEMO_SEED_PAGES, type DemoSeedTicket } from './demoSeedData';
import {
  createDriftRemediationTicket,
  createTechDebtFollowUpTicket,
  getIssue,
  getIssueMetadataByKeys,
  setIssueEntityProperty,
  transitionIssueToDone,
} from './jiraApiService';
import { syncIssueToJira } from './jiraSyncService';
import {
  getIssueState,
  getProjectSettings,
  listAllIssueStates,
  saveIssueState,
} from './kvsService';
import { computeSourceHash, mergeIssueDocs } from './mergeService';
import {
  evaluateSingleCandidate,
  extractRules,
  scoreCandidates,
} from './scoringService';

function prunePageRuleState(
  disabledRules: Record<string, string[]> | undefined,
  ruleWaivers: Record<string, RuleWaiverRecord[]> | undefined,
  pageIdsToRemove: Set<string>
): {
  disabledRules?: Record<string, string[]>;
  ruleWaivers?: Record<string, RuleWaiverRecord[]>;
} {
  let nextDisabled: Record<string, string[]> | undefined;
  if (disabledRules) {
    const copy = { ...disabledRules };
    for (const id of pageIdsToRemove) delete copy[id];
    if (Object.keys(copy).length > 0) nextDisabled = copy;
  }

  let nextWaivers: Record<string, RuleWaiverRecord[]> | undefined;
  if (ruleWaivers) {
    const copy = { ...ruleWaivers };
    for (const id of pageIdsToRemove) delete copy[id];
    if (Object.keys(copy).length > 0) nextWaivers = copy;
  }

  return { disabledRules: nextDisabled, ruleWaivers: nextWaivers };
}

export async function scanIssue(
  issueKey: string,
  projectKeyHint?: string,
  options?: {
    force?: boolean;
    useUserContext?: boolean;
    sync?: boolean;
    preserveRovo?: boolean;
  }
): Promise<{ state: IssueSpecState; settings: ProjectSettings; skipped: boolean }> {
  const issue = await getIssue(issueKey, options?.useUserContext ?? false);
  const projectKey = (projectKeyHint ?? issue.projectKey).toUpperCase();
  const settings = await getProjectSettings(projectKey);
  const existing = await getIssueState(issueKey);
  const sourceHash = computeSourceHash(issue);

  if (!options?.force && existing && existing.sourceHash === sourceHash) {
    if (
      issue.statusName !== existing.issueStatusName ||
      issue.statusCategory !== existing.issueStatusCategory
    ) {
      const updated = await saveIssueState(issue.issueKey, {
        ...existing,
        issueStatusName: issue.statusName,
        issueStatusCategory: issue.statusCategory,
      });
      await setIssueEntityProperty(
        updated.issueKey,
        SPECGUARD_ISSUE_PROPERTY_KEY,
        buildSpecGuardEntityProperty(updated)
      );
      return { state: updated, settings, skipped: true };
    }
    return { state: existing, settings, skipped: true };
  }

  const candidates = await searchCandidatePages(settings, {
    useUserContext: options?.useUserContext ?? false,
  });

  const scoredDocs = scoreCandidates(issue, candidates, settings.minConfidence);
  const mergedDocs = mergeIssueDocs(scoredDocs, existing, {
    preserveRovo: options?.preserveRovo ?? true,
  });
  const conflicts = detectConflicts(
    mergedDocs,
    existing?.conflicts,
    existing?.disabledRules,
    existing?.resolvedConflictIds,
    `${issue.summary}\n${issue.descriptionText}`,
    settings.conflictTerms
  );

  let nextState: IssueSpecState = {
    issueKey: issue.issueKey,
    projectKey,
    issueSummary: issue.summary || existing?.issueSummary,
    issueStatusName: issue.statusName ?? existing?.issueStatusName,
    issueStatusCategory: issue.statusCategory ?? existing?.issueStatusCategory,
    docs: mergedDocs,
    conflicts,
    resolvedConflictIds: existing?.resolvedConflictIds,
    pinnedPageIds: existing?.pinnedPageIds ?? [],
    removedPageIds: existing?.removedPageIds ?? [],
    disabledRules: existing?.disabledRules,
    ruleWaivers: existing?.ruleWaivers,
    customRules: existing?.customRules,
    latestComplianceReport: existing?.latestComplianceReport,
    sourceHash,
    managedCommentId: existing?.managedCommentId,
    syncedTarget: existing?.syncedTarget ?? 'NONE',
    auditLevel:
      options?.preserveRovo && existing?.auditLevel === 'ROVO_AUDITED'
        ? 'ROVO_AUDITED'
        : 'AUTO_CQL',
    lastSyncedAt: existing?.lastSyncedAt,
  };

  const shouldSync = options?.sync ?? settings.autoSync;
  if (shouldSync) {
    nextState = await syncIssueToJira(nextState, settings);
  }

  const saved = await saveIssueState(issue.issueKey, nextState);
  return { state: saved, settings, skipped: false };
}

export async function removeIssueDoc(
  issueKey: string,
  projectKeyHint: string | undefined,
  pageId: string
): Promise<IssueSpecState> {
  const existing = await getIssueState(issueKey);
  const projectKey = (projectKeyHint ?? existing?.projectKey ?? issueKey.split('-')[0]).toUpperCase();
  const settings = await getProjectSettings(projectKey);

  const removedPageIds = Array.from(
    new Set([...(existing?.removedPageIds ?? []), pageId])
  );
  const pinnedPageIds = (existing?.pinnedPageIds ?? []).filter((id) => id !== pageId);
  const docs = (existing?.docs ?? []).filter((d) => d.pageId !== pageId);
  const pruned = prunePageRuleState(
    existing?.disabledRules,
    existing?.ruleWaivers,
    new Set([pageId])
  );
  const conflicts = detectConflicts(
    docs,
    existing?.conflicts,
    pruned.disabledRules,
    existing?.resolvedConflictIds,
    existing?.issueSummary,
    settings.conflictTerms
  );

  let nextState: IssueSpecState = {
    issueKey: issueKey.toUpperCase(),
    projectKey,
    issueSummary: existing?.issueSummary,
    issueStatusName: existing?.issueStatusName,
    issueStatusCategory: existing?.issueStatusCategory,
    docs,
    conflicts,
    resolvedConflictIds: existing?.resolvedConflictIds,
    pinnedPageIds,
    removedPageIds,
    disabledRules: pruned.disabledRules,
    ruleWaivers: pruned.ruleWaivers,
    customRules: existing?.customRules,
    latestComplianceReport: existing?.latestComplianceReport,
    sourceHash: existing?.sourceHash ?? '',
    managedCommentId: existing?.managedCommentId,
    syncedTarget: existing?.syncedTarget ?? 'NONE',
    auditLevel: existing?.auditLevel ?? 'AUTO_CQL',
    lastSyncedAt: existing?.lastSyncedAt,
  };

  nextState = await syncIssueToJira(nextState, settings);
  return saveIssueState(issueKey, nextState);
}

export async function pinIssueDoc(
  issueKey: string,
  projectKeyHint: string | undefined,
  pageId: string
): Promise<IssueSpecState> {
  const page = await getPageById(pageId, true);
  if (!page) {
    throw new Error(`Confluence page ${pageId} not found or inaccessible.`);
  }

  const existing = await getIssueState(issueKey);
  const projectKey = (projectKeyHint ?? existing?.projectKey ?? issueKey.split('-')[0]).toUpperCase();
  const settings = await getProjectSettings(projectKey);

  const pinnedDoc = evaluateSingleCandidate(
    page,
    'MANUAL_PIN',
    100,
    'Manually pinned by engineer.'
  );

  const removedPageIds = (existing?.removedPageIds ?? []).filter((id) => id !== pageId);
  const pinnedPageIds = Array.from(new Set([...(existing?.pinnedPageIds ?? []), pageId]));

  const filteredExisting = (existing?.docs ?? []).filter((d) => d.pageId !== pageId);
  const docs = [pinnedDoc, ...filteredExisting];
  const conflicts = detectConflicts(
    docs,
    existing?.conflicts,
    existing?.disabledRules,
    existing?.resolvedConflictIds,
    existing?.issueSummary,
    settings.conflictTerms
  );

  let nextState: IssueSpecState = {
    issueKey: issueKey.toUpperCase(),
    projectKey,
    issueSummary: existing?.issueSummary,
    issueStatusName: existing?.issueStatusName,
    issueStatusCategory: existing?.issueStatusCategory,
    docs,
    conflicts,
    resolvedConflictIds: existing?.resolvedConflictIds,
    pinnedPageIds,
    removedPageIds,
    disabledRules: existing?.disabledRules,
    ruleWaivers: existing?.ruleWaivers,
    customRules: existing?.customRules,
    latestComplianceReport: existing?.latestComplianceReport,
    sourceHash: existing?.sourceHash ?? '',
    managedCommentId: existing?.managedCommentId,
    syncedTarget: existing?.syncedTarget ?? 'NONE',
    auditLevel: existing?.auditLevel ?? 'AUTO_CQL',
    lastSyncedAt: existing?.lastSyncedAt,
  };

  nextState = await syncIssueToJira(nextState, settings);
  return saveIssueState(issueKey, nextState);
}

function sanitizeRuleList(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw
    .slice(0, MAX_RULES_PER_DOC)
    .map((item) => {
      const cleaned = String(item ?? '').replace(/\s+/g, ' ').trim();
      if (cleaned.length <= MAX_RULE_LENGTH) {
        return cleaned;
      }
      return `${cleaned.slice(0, MAX_RULE_LENGTH - 3)}...`;
    })
    .filter(Boolean);
}

const MAX_ROVO_DOCS = 15;
const MAX_ROVO_PAGE_FETCHES = 10;
const MAX_ROVO_CONFLICTS = 10;

export async function applyRovoAudit(
  issueKey: string,
  rovoDocs: Array<Partial<MatchedDocResult> & { pageId?: string }>,
  rovoConflicts: Array<Partial<ConflictAlert>>,
  options?: { useUserContext?: boolean }
): Promise<IssueSpecState> {
  const useUserContext = options?.useUserContext ?? false;
  const issue = await getIssue(issueKey, useUserContext);
  const projectKey = issue.projectKey.toUpperCase();
  const settings = await getProjectSettings(projectKey);
  const existing = await getIssueState(issueKey);
  const existingById = new Map((existing?.docs ?? []).map((d) => [d.pageId, d]));
  const removedSet = new Set(existing?.removedPageIds ?? []);

  // Deduplicate and cap incoming Rovo docs, strictly skipping removedPageIds
  const candidateEntries: Array<Partial<MatchedDocResult> & { pageId: string }> = [];
  const seenIncomingIds = new Set<string>();
  for (const doc of Array.isArray(rovoDocs) ? rovoDocs : []) {
    const pid = String(doc?.pageId ?? '').trim();
    if (!pid || seenIncomingIds.has(pid) || removedSet.has(pid)) {
      continue;
    }
    seenIncomingIds.add(pid);
    candidateEntries.push({ ...doc, pageId: pid });
    if (candidateEntries.length >= MAX_ROVO_DOCS) {
      break;
    }
  }

  // Server-side verify any pageId not already trusted in existingById
  const unknownIds = candidateEntries
    .map((d) => d.pageId)
    .filter((pid) => !existingById.has(pid))
    .slice(0, MAX_ROVO_PAGE_FETCHES);

  const verifiedPages = new Map<string, Awaited<ReturnType<typeof getPageById>>>();
  if (unknownIds.length > 0) {
    await Promise.allSettled(
      unknownIds.map(async (pid) => {
        try {
          const page = await getPageById(pid, useUserContext);
          if (page) {
            verifiedPages.set(pid, page);
          }
        } catch (err) {
          console.warn(`Rovo audit page verification failed for ${pid}:`, err);
        }
      })
    );
  }

  const normalizedIncoming: MatchedDocResult[] = [];
  for (const d of candidateEntries) {
    const prev = existingById.get(d.pageId);
    const verified = verifiedPages.get(d.pageId);
    // Drop hallucinated or inaccessible page IDs rather than trusting LLM-supplied URLs/titles
    if (!prev && !verified) {
      continue;
    }

    const verifiedEval = verified ? evaluateSingleCandidate(verified, 'ROVO_AUDIT') : undefined;
    const mustRules = Array.isArray(d.mustRules)
      ? sanitizeRuleList(d.mustRules)
      : prev?.mustRules ?? verifiedEval?.mustRules ?? [];
    const mustNotRules = Array.isArray(d.mustNotRules)
      ? sanitizeRuleList(d.mustNotRules)
      : prev?.mustNotRules ?? verifiedEval?.mustNotRules ?? [];
    const verificationChecks =
      Array.isArray(d.verificationChecks) && d.verificationChecks.length > 0
        ? d.verificationChecks
            .slice(0, MAX_CHECKS_PER_DOC)
            .map((c) => String(c ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_RULE_LENGTH))
            .filter(Boolean)
        : [
            ...mustRules.map((r) => `MUST: ${r}`),
            ...mustNotRules.map((r) => `MUST NOT: ${r}`),
          ].slice(0, MAX_CHECKS_PER_DOC);

    // Always rebuild title, spaceKey, url, pageVersion, sourceChars from server-verified data
    normalizedIncoming.push({
      pageId: d.pageId,
      title: verified?.title ?? prev!.title,
      spaceKey: verified?.spaceKey ?? prev!.spaceKey,
      url: verified?.url ?? prev!.url,
      docType: d.docType ?? prev?.docType ?? verifiedEval?.docType ?? 'ADR',
      lifecycleStatus:
        d.lifecycleStatus ?? prev?.lifecycleStatus ?? verifiedEval?.lifecycleStatus ?? 'ACTIVE',
      supersededByRef: d.supersededByRef ?? prev?.supersededByRef ?? verifiedEval?.supersededByRef,
      confidence: typeof d.confidence === 'number' ? d.confidence : prev?.confidence ?? 85,
      source: 'ROVO_AUDIT',
      rationale:
        typeof d.rationale === 'string' && d.rationale.trim()
          ? d.rationale.replace(/\s+/g, ' ').trim().slice(0, MAX_RULE_LENGTH)
          : prev?.rationale ?? 'Audited by Rovo SpecGuard Architect.',
      mustRules,
      mustNotRules,
      verificationChecks,
      pageVersion: verified?.pageVersion ?? prev?.pageVersion,
      sourceChars:
        verified && verified.plainText.length > 0
          ? verified.plainText.length
          : prev?.sourceChars,
    });
  }

  const mergedDocs = mergeIssueDocs(normalizedIncoming, existing, {
    preserveRovo: false,
  });

  const normalizedRovoConflicts: ConflictAlert[] = (
    Array.isArray(rovoConflicts) ? rovoConflicts : []
  )
    .slice(0, MAX_ROVO_CONFLICTS)
    .map((c, idx) => {
      const pageIds = Array.isArray(c.pageIds) ? c.pageIds.map(String) : [];
      return {
        id: c.id || `rovo:${idx}:${pageIds.join(':')}`,
        severity: c.severity === 'HIGH' ? 'HIGH' : 'MEDIUM',
        pageIds,
        summary: String(c.summary ?? 'Potential specification conflict detected by Rovo.')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 300),
        recommendation: String(c.recommendation ?? 'Review with architect before implementing.')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 300),
        detectedBy: 'ROVO',
      };
    });

  // Preserve human conflict resolutions (FR-05)
  const resolvedConflictIds = existing?.resolvedConflictIds;
  const conflicts = detectConflicts(
    mergedDocs,
    normalizedRovoConflicts,
    existing?.disabledRules,
    resolvedConflictIds,
    `${issue.summary}\n${issue.descriptionText}`,
    settings.conflictTerms
  );

  let nextState: IssueSpecState = {
    issueKey: issue.issueKey,
    projectKey,
    issueSummary: issue.summary || existing?.issueSummary,
    issueStatusName: issue.statusName ?? existing?.issueStatusName,
    issueStatusCategory: issue.statusCategory ?? existing?.issueStatusCategory,
    docs: mergedDocs,
    conflicts,
    resolvedConflictIds,
    pinnedPageIds: existing?.pinnedPageIds ?? [],
    removedPageIds: existing?.removedPageIds ?? [],
    disabledRules: existing?.disabledRules,
    ruleWaivers: existing?.ruleWaivers,
    customRules: existing?.customRules,
    latestComplianceReport: existing?.latestComplianceReport,
    sourceHash: computeSourceHash(issue),
    managedCommentId: existing?.managedCommentId,
    syncedTarget: existing?.syncedTarget ?? 'NONE',
    auditLevel: 'ROVO_AUDITED',
    lastSyncedAt: existing?.lastSyncedAt,
  };

  nextState = await syncIssueToJira(nextState, settings);
  return saveIssueState(issue.issueKey, nextState);
}

export async function enrichStaleVersions(
  state: IssueSpecState,
  options?: { fetchStatus?: boolean; computeDiffs?: boolean; useUserContext?: boolean }
): Promise<IssueSpecState> {
  if (state.docs.length === 0 && !options?.fetchStatus) {
    return state;
  }

  const useUserContext = options?.useUserContext ?? false;
  let nextStatusName = state.issueStatusName;
  let nextStatusCategory = state.issueStatusCategory;
  let changed = false;

  try {
    const [versions, metaMap] = await Promise.all([
      state.docs.length > 0
        ? getLatestPageVersions(
            state.docs.map((d) => d.pageId),
            useUserContext
          )
        : Promise.resolve({} as Record<string, number>),
      options?.fetchStatus
        ? getIssueMetadataByKeys([state.issueKey], useUserContext)
        : Promise.resolve({} as Record<string, { statusName?: string; statusCategory?: IssueSpecState['issueStatusCategory'] }>),
    ]);

    const meta = metaMap[state.issueKey.toUpperCase()];
    if (meta) {
      if (meta.statusName && meta.statusName !== nextStatusName) {
        nextStatusName = meta.statusName;
        changed = true;
      }
      if (meta.statusCategory && meta.statusCategory !== nextStatusCategory) {
        nextStatusCategory = meta.statusCategory;
        changed = true;
      }
    }

    let diffFetches = 0;
    const updatedDocs = await Promise.all(
      state.docs.map(async (doc) => {
        const latestVer = versions[doc.pageId] ?? doc.latestPageVersion;
        if (latestVer && latestVer !== doc.latestPageVersion) {
          changed = true;
        }
        const candidateDoc: MatchedDocResult = {
          ...doc,
          latestPageVersion: latestVer,
        };

        if (
          options?.computeDiffs &&
          diffFetches < 3 &&
          hasDocDrift(candidateDoc) &&
          candidateDoc.driftDiff?.toVersion !== latestVer
        ) {
          diffFetches += 1;
          try {
            const page = await getPageById(doc.pageId, useUserContext);
            if (page && latestVer) {
              const rules = extractRules(page.plainText, page.title);
              changed = true;
              return {
                ...candidateDoc,
                driftDiff: computeSpecDriftDiff(doc, rules, latestVer),
              };
            }
          } catch (diffErr) {
            console.warn(`Drift diff fetch failed for ${doc.pageId}:`, diffErr);
          }
        }

        return candidateDoc;
      })
    );

    const nextState: IssueSpecState = {
      ...state,
      issueStatusName: nextStatusName,
      issueStatusCategory: nextStatusCategory,
      docs: updatedDocs,
    };

    if (changed) {
      return await saveIssueState(state.issueKey, nextState);
    }
    return nextState;
  } catch (err) {
    console.warn('Stale version check warning:', err);
    return state;
  }
}

export async function toggleIssueRule(
  issueKey: string,
  projectKeyHint: string | undefined,
  pageId: string,
  ruleType: 'MUST' | 'MUST_NOT',
  ruleText: string,
  enabled: boolean,
  audit?: {
    reason?: string;
    accountId?: string;
    displayName?: string;
    expiresInDays?: number;
    createFollowUpTicket?: boolean;
  }
): Promise<IssueSpecState> {
  const existing = await getIssueState(issueKey);
  if (!existing) {
    throw new Error(`No SpecGuard state found for ${issueKey}.`);
  }
  const projectKey = (projectKeyHint ?? existing.projectKey).toUpperCase();
  const settings = await getProjectSettings(projectKey);

  const key = makeRuleKey(ruleType, ruleText);
  const nextDisabled: Record<string, string[]> = { ...(existing.disabledRules ?? {}) };
  const nextWaivers: Record<string, RuleWaiverRecord[]> = { ...(existing.ruleWaivers ?? {}) };
  const currentForPage = new Set(nextDisabled[pageId] ?? []);
  const waiversForPage = (nextWaivers[pageId] ?? []).filter((w) => w.ruleKey !== key);

  if (enabled) {
    currentForPage.delete(key);
  } else {
    currentForPage.add(key);
    const cleanReason =
      (audit?.reason ?? '').replace(/\s+/g, ' ').trim().slice(0, 200) ||
      'Ticket exception granted';
    const expiresAt =
      audit?.expiresInDays && audit.expiresInDays > 0
        ? addDaysIsoDate(audit.expiresInDays)
        : undefined;

    let followUpIssueKey: string | undefined;
    if (audit?.createFollowUpTicket) {
      const docTitle =
        existing.docs.find((d) => d.pageId === pageId)?.title ?? `Page ${pageId}`;
      try {
        const created = await createTechDebtFollowUpTicket({
          projectKey,
          parentIssueKey: existing.issueKey,
          specTitle: docTitle,
          ruleType,
          ruleText,
          reason: cleanReason,
          expiresAt,
        });
        followUpIssueKey = created.createdKey;
      } catch (err) {
        console.warn(`Tech debt follow-up ticket creation failed for ${issueKey}:`, err);
      }
    }

    waiversForPage.push({
      ruleKey: key,
      ruleType,
      ruleText,
      reason: cleanReason,
      waivedByAccountId: audit?.accountId ?? 'unknown',
      waivedByName: audit?.displayName,
      waivedAt: new Date().toISOString(),
      expiresAt,
      followUpIssueKey,
    });
  }

  if (currentForPage.size > 0) {
    nextDisabled[pageId] = Array.from(currentForPage);
  } else {
    delete nextDisabled[pageId];
  }

  if (waiversForPage.length > 0) {
    nextWaivers[pageId] = waiversForPage;
  } else {
    delete nextWaivers[pageId];
  }

  const conflicts = detectConflicts(
    existing.docs,
    existing.conflicts,
    nextDisabled,
    existing.resolvedConflictIds,
    existing.issueSummary,
    settings.conflictTerms
  );

  let nextState: IssueSpecState = {
    ...existing,
    disabledRules: Object.keys(nextDisabled).length > 0 ? nextDisabled : undefined,
    ruleWaivers: Object.keys(nextWaivers).length > 0 ? nextWaivers : undefined,
    conflicts,
  };
  nextState = await syncIssueToJira(nextState, settings);
  return saveIssueState(issueKey, nextState);
}

export async function submitComplianceReport(
  issueKey: string,
  input: {
    agentName?: string;
    summary?: string;
    checks: ComplianceCheckResult[];
  },
  options?: { useUserContext?: boolean }
): Promise<IssueSpecState> {
  const useUserContext = options?.useUserContext ?? false;
  if (useUserContext) {
    // Verify caller has permission to access the target Jira issue before mutating compliance state
    await getIssue(issueKey, true);
  }
  let existing = await getIssueState(issueKey);
  if (!existing) {
    const scanned = await scanIssue(issueKey, undefined, {
      force: true,
      useUserContext,
    });
    existing = scanned.state;
  }

  const settings = await getProjectSettings(existing.projectKey);
  const checks = input.checks.slice(0, 30);
  const passCount = checks.filter((c) => c.status === 'PASS').length;
  const failCount = checks.filter((c) => c.status === 'FAIL').length;
  const waivedCount = checks.filter((c) => c.status === 'WAIVED').length;

  const overallStatus: ComplianceReport['overallStatus'] =
    failCount > 0 ? 'FAILED' : passCount > 0 ? 'PASSED' : 'PARTIAL';

  const verifiedSpecVersions: Record<string, number> = {};
  for (const doc of existing.docs) {
    if (doc.pageVersion) {
      verifiedSpecVersions[doc.pageId] = doc.pageVersion;
    }
  }

  const report: ComplianceReport = {
    agentName: (input.agentName ?? 'Coding Agent').trim().slice(0, 80) || 'Coding Agent',
    submittedAt: new Date().toISOString(),
    summary:
      (input.summary ?? '').replace(/\s+/g, ' ').trim().slice(0, 500) ||
      `Verified ${checks.length} guardrail(s): ${passCount} passed, ${failCount} failed, ${waivedCount} waived.`,
    overallStatus,
    passCount,
    failCount,
    waivedCount,
    checks,
    verifiedSpecVersions:
      Object.keys(verifiedSpecVersions).length > 0 ? verifiedSpecVersions : undefined,
  };

  let nextState: IssueSpecState = {
    ...existing,
    latestComplianceReport: report,
  };
  nextState = await syncIssueToJira(nextState, settings);
  return saveIssueState(issueKey, nextState);
}

export async function resolveIssueConflict(
  issueKey: string,
  projectKeyHint: string | undefined,
  conflictId: string
): Promise<IssueSpecState> {
  const existing = await getIssueState(issueKey);
  if (!existing) {
    throw new Error(`No SpecGuard state found for ${issueKey}.`);
  }
  const projectKey = (projectKeyHint ?? existing.projectKey).toUpperCase();
  const settings = await getProjectSettings(projectKey);

  const resolvedConflictIds = Array.from(
    new Set([...(existing.resolvedConflictIds ?? []), conflictId])
  );
  const conflicts = detectConflicts(
    existing.docs,
    existing.conflicts,
    existing.disabledRules,
    resolvedConflictIds,
    existing.issueSummary,
    settings.conflictTerms
  );

  let nextState: IssueSpecState = {
    ...existing,
    resolvedConflictIds,
    conflicts,
  };
  nextState = await syncIssueToJira(nextState, settings);
  return saveIssueState(issueKey, nextState);
}

export async function dismissOutdatedDocs(
  issueKey: string,
  projectKeyHint: string | undefined
): Promise<IssueSpecState> {
  const existing = await getIssueState(issueKey);
  if (!existing) {
    throw new Error(`No SpecGuard state found for ${issueKey}.`);
  }
  const projectKey = (projectKeyHint ?? existing.projectKey).toUpperCase();
  const settings = await getProjectSettings(projectKey);

  const outdatedIds = new Set(
    existing.docs
      .filter(
        (d) =>
          d.lifecycleStatus === 'DEPRECATED' || d.lifecycleStatus === 'SUPERSEDED'
      )
      .map((d) => d.pageId)
  );

  const removedPageIds = Array.from(
    new Set([...existing.removedPageIds, ...outdatedIds])
  );
  const pinnedPageIds = existing.pinnedPageIds.filter((id) => !outdatedIds.has(id));
  const docs = existing.docs.filter((d) => !outdatedIds.has(d.pageId));
  const pruned = prunePageRuleState(
    existing.disabledRules,
    existing.ruleWaivers,
    outdatedIds
  );
  const conflicts = detectConflicts(
    docs,
    existing.conflicts,
    pruned.disabledRules,
    existing.resolvedConflictIds,
    existing.issueSummary,
    settings.conflictTerms
  );

  let nextState: IssueSpecState = {
    ...existing,
    docs,
    conflicts,
    disabledRules: pruned.disabledRules,
    ruleWaivers: pruned.ruleWaivers,
    pinnedPageIds,
    removedPageIds,
  };
  nextState = await syncIssueToJira(nextState, settings);
  return saveIssueState(issueKey, nextState);
}

export async function addCustomIssueRule(
  issueKey: string,
  projectKeyHint: string | undefined,
  ruleType: 'MUST' | 'MUST_NOT',
  text: string
): Promise<IssueSpecState> {
  const trimmed = text.trim();
  if (!trimmed) {
    throw new Error('Rule text is required.');
  }
  const existing = await getIssueState(issueKey);
  const projectKey = (projectKeyHint ?? existing?.projectKey ?? issueKey.split('-')[0]).toUpperCase();
  const settings = await getProjectSettings(projectKey);

  const newRule: CustomTicketRule = {
    id: randomUUID().slice(0, 8),
    ruleType,
    text: trimmed,
    enabled: true,
  };

  let nextState: IssueSpecState = {
    issueKey: issueKey.toUpperCase(),
    projectKey,
    issueSummary: existing?.issueSummary,
    issueStatusName: existing?.issueStatusName,
    issueStatusCategory: existing?.issueStatusCategory,
    docs: existing?.docs ?? [],
    conflicts: existing?.conflicts ?? [],
    resolvedConflictIds: existing?.resolvedConflictIds,
    pinnedPageIds: existing?.pinnedPageIds ?? [],
    removedPageIds: existing?.removedPageIds ?? [],
    disabledRules: existing?.disabledRules,
    ruleWaivers: existing?.ruleWaivers,
    customRules: [...(existing?.customRules ?? []), newRule],
    latestComplianceReport: existing?.latestComplianceReport,
    sourceHash: existing?.sourceHash ?? '',
    managedCommentId: existing?.managedCommentId,
    syncedTarget: existing?.syncedTarget ?? 'NONE',
    auditLevel: existing?.auditLevel ?? 'AUTO_CQL',
    lastSyncedAt: existing?.lastSyncedAt,
  };
  nextState = await syncIssueToJira(nextState, settings);
  return saveIssueState(issueKey, nextState);
}

export async function toggleCustomIssueRule(
  issueKey: string,
  projectKeyHint: string | undefined,
  ruleId: string,
  enabled: boolean
): Promise<IssueSpecState> {
  const existing = await getIssueState(issueKey);
  if (!existing) {
    throw new Error(`No SpecGuard state found for ${issueKey}.`);
  }
  const projectKey = (projectKeyHint ?? existing.projectKey).toUpperCase();
  const settings = await getProjectSettings(projectKey);

  const customRules = (existing.customRules ?? []).map((r) =>
    r.id === ruleId ? { ...r, enabled } : r
  );

  let nextState: IssueSpecState = {
    ...existing,
    customRules,
  };
  nextState = await syncIssueToJira(nextState, settings);
  return saveIssueState(issueKey, nextState);
}

export async function deleteCustomIssueRule(
  issueKey: string,
  projectKeyHint: string | undefined,
  ruleId: string
): Promise<IssueSpecState> {
  const existing = await getIssueState(issueKey);
  if (!existing) {
    throw new Error(`No SpecGuard state found for ${issueKey}.`);
  }
  const projectKey = (projectKeyHint ?? existing.projectKey).toUpperCase();
  const settings = await getProjectSettings(projectKey);

  const customRules = (existing.customRules ?? []).filter((r) => r.id !== ruleId);

  let nextState: IssueSpecState = {
    ...existing,
    customRules,
  };
  nextState = await syncIssueToJira(nextState, settings);
  return saveIssueState(issueKey, nextState);
}

export async function createRemediationForDrift(
  issueKey: string,
  projectKeyHint: string | undefined,
  pageId: string
): Promise<CreateRemediationResponse> {
  const existing = await getIssueState(issueKey);
  if (!existing) {
    throw new Error(`No SpecGuard state found for ${issueKey}.`);
  }
  const doc = existing.docs.find((d) => d.pageId === pageId);
  if (!doc) {
    throw new Error(`Spec ${pageId} is not linked to ${issueKey}.`);
  }

  let diff = doc.driftDiff;
  if (!diff && hasDocDrift(doc)) {
    try {
      const page = await getPageById(doc.pageId, false);
      if (page) {
        const rules = extractRules(page.plainText, page.title);
        diff = computeSpecDriftDiff(
          doc,
          rules,
          doc.latestPageVersion ?? page.pageVersion ?? (doc.pageVersion ?? 1) + 1
        );
      }
    } catch {
      // Proceed without diff details if page fetch fails
    }
  }

  const affectedFiles = Array.from(
    new Set(
      (existing.latestComplianceReport?.checks ?? [])
        .map((c) => c.evidence?.trim())
        .filter((ev): ev is string => Boolean(ev))
    )
  ).slice(0, 5);

  const projectKey = (projectKeyHint ?? existing.projectKey).toUpperCase();
  return createDriftRemediationTicket({
    projectKey,
    sourceIssueKey: existing.issueKey,
    sourceIssueSummary: existing.issueSummary,
    specTitle: doc.title,
    specUrl: doc.url,
    fromVersion: diff?.fromVersion ?? doc.pageVersion ?? 1,
    toVersion: diff?.toVersion ?? doc.latestPageVersion ?? (doc.pageVersion ?? 1) + 1,
    addedMust: diff?.addedMust ?? [],
    removedMust: diff?.removedMust ?? [],
    addedMustNot: diff?.addedMustNot ?? [],
    removedMustNot: diff?.removedMustNot ?? [],
    affectedFiles,
  });
}

export async function applyDemoTicketPreset(
  issueKey: string,
  projectKey: string,
  preset: NonNullable<DemoSeedTicket['demoPreset']>
): Promise<IssueSpecState> {
  if (preset.kind === 'SHIPPED_DRIFT') {
    await transitionIssueToDone(issueKey);
  }

  const { state, settings } = await scanIssue(issueKey, projectKey, {
    force: true,
    useUserContext: false,
  });

  const seedPage = DEMO_SEED_PAGES.find((p) =>
    p.title.startsWith(preset.targetSpecPrefix)
  );
  const v1Rules = seedPage
    ? extractRules(stripConfluenceHtml(seedPage.storageHtml), seedPage.title)
    : undefined;

  const verifiedSpecVersions: Record<string, number> = {};
  const updatedDocs = state.docs.map((doc) => {
    const isTarget = doc.title.startsWith(preset.targetSpecPrefix);
    if (!isTarget) {
      if (doc.pageVersion) {
        verifiedSpecVersions[doc.pageId] = doc.pageVersion;
      }
      return doc;
    }

    const currentVersion = Math.max(2, doc.latestPageVersion ?? doc.pageVersion ?? 2);
    const prevVersion = currentVersion - 1;
    verifiedSpecVersions[doc.pageId] = prevVersion;

    const prevMust = v1Rules?.mustRules ?? doc.mustRules;
    const prevMustNot = v1Rules?.mustNotRules ?? doc.mustNotRules;
    const prevChecks = v1Rules?.verificationChecks ?? doc.verificationChecks;

    return {
      ...doc,
      pageVersion: prevVersion,
      latestPageVersion: currentVersion,
      mustRules: prevMust,
      mustNotRules: prevMustNot,
      verificationChecks: prevChecks,
      driftDiff: computeSpecDriftDiff(
        {
          mustRules: prevMust,
          mustNotRules: prevMustNot,
          pageVersion: prevVersion,
        },
        {
          mustRules: doc.mustRules,
          mustNotRules: doc.mustNotRules,
        },
        currentVersion
      ),
    };
  });

  const latestComplianceReport: ComplianceReport | undefined =
    preset.kind === 'SHIPPED_DRIFT'
      ? {
          agentName: 'Claude Code',
          submittedAt: new Date(Date.now() - 3600_000).toISOString(),
          summary:
            'Verified BA-004 v1 grace period & non-PII audit trail and ADR-002 Drizzle ORM repositories.',
          overallStatus: 'PASSED',
          passCount: 3,
          failCount: 0,
          waivedCount: 0,
          verifiedSpecVersions,
          checks: [
            {
              ruleText:
                'Write an audit_events record containing actorId, action "SUBSCRIPTION_CANCELLED", subscriptionId, and correlationId for every cancellation event.',
              status: 'PASS',
              evidence: 'src/db/repositories/auditRepo.ts',
            },
            {
              ruleText:
                'Set status = "PENDING_CANCELLATION" and populate gracePeriodEndsAt rather than immediately deleting or hard-revoking access before period end.',
              status: 'PASS',
              evidence: 'src/db/repositories/subscriptionRepo.ts',
            },
            {
              ruleText:
                'Route all PostgreSQL reads and writes through Drizzle ORM repository modules under src/db/repositories/.',
              status: 'PASS',
              evidence: 'src/server.ts',
            },
          ],
        }
      : state.latestComplianceReport;

  let nextState: IssueSpecState = {
    ...state,
    docs: updatedDocs,
    latestComplianceReport,
  };
  nextState = await syncIssueToJira(nextState, settings);
  return saveIssueState(issueKey, nextState);
}


export async function migrateSupersededSpec(
  oldPageId: string,
  projectKeyFilter?: string,
  allowedProjects?: Set<string>
): Promise<MigrateSupersedeResponse> {
  const normalizedFilter = projectKeyFilter?.trim().toUpperCase();
  const states = await listAllIssueStates(100);
  const affectedStates = states.filter((s) => {
    const proj = s.projectKey.toUpperCase();
    if (allowedProjects && !allowedProjects.has(proj)) {
      return false;
    }
    if (normalizedFilter && proj !== normalizedFilter) {
      return false;
    }
    return s.docs.some((d) => d.pageId === oldPageId);
  });

  if (affectedStates.length === 0) {
    throw new Error(`No tracked tickets reference spec ${oldPageId}.`);
  }

  const oldDoc = affectedStates[0].docs.find((d) => d.pageId === oldPageId)!;
  const supersededByRef = oldDoc.supersededByRef;
  if (!supersededByRef) {
    throw new Error(`"${oldDoc.title}" does not declare a replacement spec (Superseded by ...).`);
  }

  const firstSettings = await getProjectSettings(affectedStates[0].projectKey);
  const replacement = await findReplacementPage(
    firstSettings,
    supersededByRef,
    oldPageId
  );
  if (!replacement) {
    throw new Error(
      `Could not locate replacement Confluence page matching "${supersededByRef}".`
    );
  }

  const newDocBase = evaluateSingleCandidate(
    replacement,
    'MANUAL_PIN',
    100,
    `Migrated from superseded "${oldDoc.title}".`
  );

  const liveMeta = await getIssueMetadataByKeys(
    affectedStates.map((s) => s.issueKey)
  );

  const migratedTicketKeys: string[] = [];
  const skippedTicketKeys: string[] = [];

  for (const state of affectedStates) {
    const statusCategory =
      liveMeta[state.issueKey.toUpperCase()]?.statusCategory ??
      state.issueStatusCategory;
    if (statusCategory === 'done') {
      skippedTicketKeys.push(state.issueKey);
      continue;
    }

    const removedPageIds = Array.from(
      new Set([...state.removedPageIds, oldPageId])
    ).filter((id) => id !== replacement.pageId);
    const pinnedPageIds = Array.from(
      new Set([
        ...state.pinnedPageIds.filter((id) => id !== oldPageId),
        replacement.pageId,
      ])
    );

    const remainingDocs = state.docs.filter(
      (d) => d.pageId !== oldPageId && d.pageId !== replacement.pageId
    );
    const docs = [newDocBase, ...remainingDocs];
    const pruned = prunePageRuleState(
      state.disabledRules,
      state.ruleWaivers,
      new Set([oldPageId])
    );
    const settings = await getProjectSettings(state.projectKey);
    const conflicts = detectConflicts(
      docs,
      state.conflicts,
      pruned.disabledRules,
      state.resolvedConflictIds,
      state.issueSummary,
      settings.conflictTerms
    );

    let nextState: IssueSpecState = {
      ...state,
      docs,
      conflicts,
      disabledRules: pruned.disabledRules,
      ruleWaivers: pruned.ruleWaivers,
      pinnedPageIds,
      removedPageIds,
    };
    nextState = await syncIssueToJira(nextState, settings);
    await saveIssueState(state.issueKey, nextState);
    migratedTicketKeys.push(state.issueKey);
  }

  return {
    oldPageId,
    newPageId: replacement.pageId,
    newPageTitle: replacement.title,
    migratedTicketKeys,
    skippedTicketKeys,
  };
}