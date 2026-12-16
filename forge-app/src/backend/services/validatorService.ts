import {
  getEffectiveDocRules,
  getExpiredWaivers,
  isComplianceReportOutdated,
} from '../../shared/rules';
import type { IssueSpecState } from '../../shared/types';

export interface ComplianceGateResult {
  result: boolean;
  errorMessage?: string;
}

/**
 * Pure compliance gate evaluator for jira:workflowValidator.
 * Blocks transitions when unresolved HIGH conflicts, expired waivers,
 * or unverified/outdated active MUST/MUST NOT rules exist.
 */
export function evaluateComplianceGate(
  state: IssueSpecState | undefined,
  nowIso = new Date().toISOString()
): ComplianceGateResult {
  if (!state || state.docs.length === 0) {
    return { result: true };
  }

  const reasons: string[] = [];

  const highConflicts = state.conflicts.filter((c) => c.severity === 'HIGH');
  if (highConflicts.length > 0) {
    const first = highConflicts[0].summary;
    reasons.push(
      `${highConflicts.length} unresolved HIGH spec conflict(s): ${first}`
    );
  }

  const expiredWaivers = getExpiredWaivers(state, nowIso);
  if (expiredWaivers.length > 0) {
    const first = expiredWaivers[0];
    reasons.push(
      `${expiredWaivers.length} expired rule waiver(s) (e.g. "${first.docTitle}" expired ${first.waiver.expiresAt?.slice(0, 10)})`
    );
  }

  const activeDocs = state.docs.filter(
    (d) => d.lifecycleStatus === 'ACTIVE' || d.lifecycleStatus === 'DRAFT'
  );
  const activeRuleCount =
    activeDocs.reduce((sum, doc) => {
      const eff = getEffectiveDocRules(doc, state.disabledRules);
      return sum + eff.activeMust.length + eff.activeMustNot.length;
    }, 0) + (state.customRules ?? []).filter((r) => r.enabled).length;

  if (activeRuleCount > 0) {
    const report = state.latestComplianceReport;
    if (!report) {
      reasons.push(
        `${activeRuleCount} active guardrail rule(s) have not been verified by a coding agent (submit-compliance-report)`
      );
    } else if (report.overallStatus === 'FAILED') {
      reasons.push(
        `Latest agent compliance report FAILED (${report.failCount} failed check(s))`
      );
    } else if (report.overallStatus !== 'PASSED') {
      reasons.push(
        `Latest agent compliance report status is ${report.overallStatus} (must be PASSED)`
      );
    } else if (isComplianceReportOutdated(state)) {
      reasons.push(
        'Latest agent compliance report is OUTDATED because a linked Confluence spec changed'
      );
    }
  }

  if (reasons.length === 0) {
    return { result: true };
  }

  const message = `SpecGuard Compliance Gate blocked transition for ${state.issueKey}: ${reasons.join('; ')}. Resolve in the SpecGuard panel before transitioning.`;
  return {
    result: false,
    errorMessage: message.slice(0, 500),
  };
}
