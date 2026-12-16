import { getIssueState } from './services/kvsService';
import {
  evaluateComplianceGate,
  type ComplianceGateResult,
} from './services/validatorService';

interface WorkflowValidatorPayload {
  issue?: {
    key?: string;
    id?: string;
  };
}

/**
 * Forge jira:workflowValidator handler.
 * Reads persisted @forge/kvs state for the transitioning issue and blocks
 * when unresolved HIGH conflicts, expired waivers, or unverified rules exist.
 */
export async function runComplianceGate(
  payload: WorkflowValidatorPayload
): Promise<ComplianceGateResult> {
  const issueKey = payload?.issue?.key;
  if (!issueKey) {
    return { result: true };
  }

  try {
    const state = await getIssueState(issueKey);
    return evaluateComplianceGate(state);
  } catch (err) {
    console.warn(`SpecGuard workflowValidator error for ${issueKey}:`, err);
    return { result: true };
  }
}
