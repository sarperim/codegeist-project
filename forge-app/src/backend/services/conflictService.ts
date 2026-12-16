import { getEffectiveDocRules, makeRuleKey } from '../../shared/rules';
import type { ConflictAlert, MatchedDocResult } from '../../shared/types';

const POLARITY_TERMS = [
  'rest',
  'graphql',
  'grpc',
  'soap',
  'prisma',
  'drizzle',
  'raw sql',
  'jwt',
  'session',
  'mongodb',
  'postgresql',
  'hard-delete',
];

function escapeRegex(value: string): string {
  return value.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&');
}

function extractTerms(rules: string[]): Set<string> {
  const joined = rules.join(' ');
  const found = new Set<string>();
  for (const term of POLARITY_TERMS) {
    const regex = new RegExp(`\\b${escapeRegex(term)}\\b`, 'i');
    if (regex.test(joined)) {
      found.add(term);
    }
  }
  return found;
}

function collectMatchingRuleKeys(
  rules: string[],
  ruleType: 'MUST' | 'MUST_NOT',
  terms: string[]
): string[] {
  const keys: string[] = [];
  for (const rule of rules) {
    if (
      terms.some((term) => new RegExp(`\\b${escapeRegex(term)}\\b`, 'i').test(rule))
    ) {
      keys.push(makeRuleKey(ruleType, rule));
    }
  }
  return keys;
}

/**
 * Two-tier conflict detector:
 * 1. Flags DEPRECATED / SUPERSEDED linked docs.
 * 2. Detects heuristic MUST vs MUST NOT polarity contradictions across ACTIVE docs.
 * 3. Preserves valid Rovo-detected semantic conflicts whose pages remain linked (unless resolved).
 */
export function detectConflicts(
  docs: MatchedDocResult[],
  existingRovoConflicts: ConflictAlert[] = [],
  disabledRules?: Record<string, string[]>,
  resolvedConflictIds?: string[]
): ConflictAlert[] {
  const alerts: ConflictAlert[] = [];
  const seenIds = new Set<string>();
  const linkedPageIds = new Set(docs.map((d) => d.pageId));
  const resolvedSet = new Set(resolvedConflictIds ?? []);

  // 1. Lifecycle warnings for Deprecated / Superseded docs
  for (const doc of docs) {
    if (doc.lifecycleStatus === 'DEPRECATED' || doc.lifecycleStatus === 'SUPERSEDED') {
      const id = `lifecycle:${doc.pageId}`;
      seenIds.add(id);
      const replacement = doc.supersededByRef
        ? ` Link ${doc.supersededByRef} instead.`
        : ' Replace with the active successor ADR.';
      alerts.push({
        id,
        severity: 'MEDIUM',
        pageIds: [doc.pageId],
        summary: `${doc.title} is marked ${doc.lifecycleStatus}.`,
        recommendation: `Exclude outdated rules from ${doc.title}.${replacement}`,
        detectedBy: 'HEURISTIC',
      });
    }
  }

  // 2. Heuristic MUST vs MUST NOT polarity check across ACTIVE docs
  const activeDocs = docs.filter((d) => d.lifecycleStatus === 'ACTIVE');
  for (let i = 0; i < activeDocs.length; i += 1) {
    for (let j = i + 1; j < activeDocs.length; j += 1) {
      const docA = activeDocs[i];
      const docB = activeDocs[j];

      const effA = getEffectiveDocRules(docA, disabledRules);
      const effB = getEffectiveDocRules(docB, disabledRules);

      const aMust = extractTerms(effA.activeMust);
      const aMustNot = extractTerms(effA.activeMustNot);
      const bMust = extractTerms(effB.activeMust);
      const bMustNot = extractTerms(effB.activeMustNot);

      const clashesAB: string[] = [];
      for (const term of aMust) {
        if (bMustNot.has(term)) {
          clashesAB.push(term);
        }
      }
      const clashesBA: string[] = [];
      for (const term of bMust) {
        if (aMustNot.has(term)) {
          clashesBA.push(term);
        }
      }

      const clashes = [...clashesAB, ...clashesBA];
      if (clashes.length > 0) {
        const pair = [docA.pageId, docB.pageId].sort();
        const id = `heuristic:${pair.join(':')}`;
        if (!seenIds.has(id)) {
          seenIds.add(id);
          const uniqueTerms = Array.from(new Set(clashes)).join(', ');
          const keysA = Array.from(
            new Set([
              ...collectMatchingRuleKeys(effA.activeMust, 'MUST', clashesAB),
              ...collectMatchingRuleKeys(effA.activeMustNot, 'MUST_NOT', clashesBA),
            ])
          );
          const keysB = Array.from(
            new Set([
              ...collectMatchingRuleKeys(effB.activeMust, 'MUST', clashesBA),
              ...collectMatchingRuleKeys(effB.activeMustNot, 'MUST_NOT', clashesAB),
            ])
          );
          alerts.push({
            id,
            severity: 'HIGH',
            pageIds: pair,
            summary: `Conflicting MUST vs MUST NOT rules around (${uniqueTerms}) between "${docA.title}" and "${docB.title}".`,
            recommendation:
              'Pause implementation and ask a tech lead/architect to clarify which ADR takes precedence for this ticket.',
            detectedBy: 'HEURISTIC',
            conflictingRuleKeys: {
              [docA.pageId]: keysA,
              [docB.pageId]: keysB,
            },
          });
        }
      }
    }
  }

  // 3. Preserve Rovo semantic conflicts if their referenced pages are still linked and not resolved
  for (const rovoAlert of existingRovoConflicts) {
    if (
      rovoAlert.detectedBy === 'ROVO' &&
      !resolvedSet.has(rovoAlert.id) &&
      rovoAlert.pageIds.every((pid) => linkedPageIds.has(pid)) &&
      !seenIds.has(rovoAlert.id)
    ) {
      seenIds.add(rovoAlert.id);
      alerts.push(rovoAlert);
    }
  }

  return alerts;
}
