import type {
  ConflictAlert,
  IssueSpecState,
  MatchedDocResult,
  SpecDriftRuleDiff,
} from './types';

export const CONFLICT_TECH_TERMS = [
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
  'soft-delete',
  'pii',
  'orm',
  'nosql',
  'oauth',
  'cookie',
  'redis',
  'kafka',
  'sqs',
  'rabbitmq',
] as const;

const CONFLICT_STOPWORDS = new Set([
  'this',
  'that',
  'with',
  'from',
  'have',
  'must',
  'should',
  'conflict',
  'conflicting',
  'please',
  'confirm',
  'before',
  'proceeding',
  'between',
  'rules',
  'rule',
  'spec',
  'specs',
  'page',
  'pages',
  'ticket',
  'issue',
  'only',
  'explicitly',
  'requires',
  'mandates',
]);

function escapeRegex(value: string): string {
  return value.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&');
}

function matchesWholeTerm(text: string, term: string): boolean {
  return new RegExp(`\\b${escapeRegex(term)}\\b`, 'i').test(text);
}

function extractSignificantWords(text: string): Set<string> {
  const words = text.toLowerCase().match(/[a-z0-9]{4,}/g) ?? [];
  return new Set(words.filter((w) => !CONFLICT_STOPWORDS.has(w)));
}

export function makeRuleKey(ruleType: 'MUST' | 'MUST_NOT', text: string): string {
  return `${ruleType}:${text.replace(/\s+/g, ' ').trim().toLowerCase()}`;
}

export function isRuleDisabled(
  disabledRules: Record<string, string[]> | undefined,
  pageId: string,
  ruleType: 'MUST' | 'MUST_NOT',
  text: string
): boolean {
  if (!disabledRules) {
    return false;
  }
  const disabledForPage = disabledRules[pageId];
  if (!Array.isArray(disabledForPage) || disabledForPage.length === 0) {
    return false;
  }
  const key = makeRuleKey(ruleType, text);
  return disabledForPage.includes(key);
}

export interface EffectiveDocRules {
  activeMust: string[];
  activeMustNot: string[];
  waivedMust: string[];
  waivedMustNot: string[];
  activeChecks: string[];
}

export function getEffectiveDocRules(
  doc: MatchedDocResult,
  disabledRules?: Record<string, string[]>
): EffectiveDocRules {
  const activeMust: string[] = [];
  const waivedMust: string[] = [];
  for (const rule of doc.mustRules) {
    if (isRuleDisabled(disabledRules, doc.pageId, 'MUST', rule)) {
      waivedMust.push(rule);
    } else {
      activeMust.push(rule);
    }
  }

  const activeMustNot: string[] = [];
  const waivedMustNot: string[] = [];
  for (const rule of doc.mustNotRules) {
    if (isRuleDisabled(disabledRules, doc.pageId, 'MUST_NOT', rule)) {
      waivedMustNot.push(rule);
    } else {
      activeMustNot.push(rule);
    }
  }

  const activeChecks = [
    ...activeMust.map((r) => `MUST: ${r}`),
    ...activeMustNot.map((r) => `MUST NOT: ${r}`),
  ];

  return {
    activeMust,
    activeMustNot,
    waivedMust,
    waivedMustNot,
    activeChecks,
  };
}

/**
 * Returns a map from active ruleKey -> matching HIGH-severity ConflictAlerts for a doc.
 * Uses explicit `conflictingRuleKeys` when available, otherwise matches tech terms or keyword overlap.
 */
export function getConflictingRuleMapForDoc(
  doc: MatchedDocResult,
  conflicts: ConflictAlert[],
  disabledRules?: Record<string, string[]>
): Map<string, ConflictAlert[]> {
  const result = new Map<string, ConflictAlert[]>();
  const highConflicts = conflicts.filter(
    (c) => c.severity === 'HIGH' && c.pageIds.includes(doc.pageId)
  );
  if (highConflicts.length === 0) {
    return result;
  }

  const activeRules: Array<{ key: string; text: string }> = [];
  for (const rule of doc.mustRules) {
    if (!isRuleDisabled(disabledRules, doc.pageId, 'MUST', rule)) {
      activeRules.push({ key: makeRuleKey('MUST', rule), text: rule });
    }
  }
  for (const rule of doc.mustNotRules) {
    if (!isRuleDisabled(disabledRules, doc.pageId, 'MUST_NOT', rule)) {
      activeRules.push({ key: makeRuleKey('MUST_NOT', rule), text: rule });
    }
  }

  if (activeRules.length === 0) {
    return result;
  }

  const addMatch = (key: string, alert: ConflictAlert): void => {
    const list = result.get(key) ?? [];
    if (!list.some((existing) => existing.id === alert.id)) {
      list.push(alert);
      result.set(key, list);
    }
  };

  for (const alert of highConflicts) {
    const explicitKeys = alert.conflictingRuleKeys?.[doc.pageId];
    if (explicitKeys && explicitKeys.length > 0) {
      const keySet = new Set(explicitKeys);
      for (const rule of activeRules) {
        if (keySet.has(rule.key)) {
          addMatch(rule.key, alert);
        }
      }
      continue;
    }

    const alertText = `${alert.summary} ${alert.recommendation}`;
    const matchedTerms = CONFLICT_TECH_TERMS.filter((term) =>
      matchesWholeTerm(alertText, term)
    );

    if (matchedTerms.length > 0) {
      for (const rule of activeRules) {
        if (matchedTerms.some((term) => matchesWholeTerm(rule.text, term))) {
          addMatch(rule.key, alert);
        }
      }
      continue;
    }

    const summaryWords = extractSignificantWords(alert.summary);
    if (summaryWords.size === 0) {
      continue;
    }

    let bestScore = 0;
    const scored = activeRules.map((rule) => {
      const ruleWords = extractSignificantWords(rule.text);
      let overlap = 0;
      for (const word of summaryWords) {
        if (ruleWords.has(word)) {
          overlap += 1;
        }
      }
      if (overlap > bestScore) {
        bestScore = overlap;
      }
      return { key: rule.key, overlap };
    });

    if (bestScore > 0) {
      for (const entry of scored) {
        if (entry.overlap === bestScore) {
          addMatch(entry.key, alert);
        }
      }
    }
  }

  return result;
}

export function hasDocDrift(
  doc: Pick<MatchedDocResult, 'pageVersion' | 'latestPageVersion'>
): boolean {
  return Boolean(
    doc.latestPageVersion &&
      doc.pageVersion &&
      doc.latestPageVersion > doc.pageVersion
  );
}

export function isTicketImplemented(
  state: Pick<IssueSpecState, 'issueStatusCategory' | 'latestComplianceReport'>
): boolean {
  return (
    state.issueStatusCategory === 'done' ||
    state.latestComplianceReport?.overallStatus === 'PASSED'
  );
}

export function isComplianceReportOutdated(
  state: Pick<IssueSpecState, 'docs' | 'latestComplianceReport'>
): boolean {
  const report = state.latestComplianceReport;
  if (!report) {
    return false;
  }
  const verifiedVersions = report.verifiedSpecVersions;
  return state.docs.some((doc) => {
    if (hasDocDrift(doc)) {
      return true;
    }
    const verifiedVer = verifiedVersions?.[doc.pageId];
    const currentVer = doc.latestPageVersion ?? doc.pageVersion;
    return Boolean(verifiedVer && currentVer && currentVer > verifiedVer);
  });
}

export function hasRuleLevelChanges(diff?: SpecDriftRuleDiff): boolean {
  if (!diff) {
    return false;
  }
  return (
    diff.addedMust.length > 0 ||
    diff.removedMust.length > 0 ||
    diff.addedMustNot.length > 0 ||
    diff.removedMustNot.length > 0
  );
}

function diffRuleArrays(prev: string[], next: string[]): { added: string[]; removed: string[] } {
  const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();
  const prevSet = new Set(prev.map(norm));
  const nextSet = new Set(next.map(norm));
  return {
    added: next.filter((r) => !prevSet.has(norm(r))),
    removed: prev.filter((r) => !nextSet.has(norm(r))),
  };
}

export function computeSpecDriftDiff(
  prevDoc: Pick<MatchedDocResult, 'mustRules' | 'mustNotRules' | 'pageVersion'>,
  nextRules: { mustRules: string[]; mustNotRules: string[] },
  toVersion: number,
  detectedAt = new Date().toISOString()
): SpecDriftRuleDiff {
  const mustDiff = diffRuleArrays(prevDoc.mustRules ?? [], nextRules.mustRules ?? []);
  const mustNotDiff = diffRuleArrays(
    prevDoc.mustNotRules ?? [],
    nextRules.mustNotRules ?? []
  );

  return {
    fromVersion: prevDoc.pageVersion ?? Math.max(1, toVersion - 1),
    toVersion,
    addedMust: mustDiff.added,
    removedMust: mustDiff.removed,
    addedMustNot: mustNotDiff.added,
    removedMustNot: mustNotDiff.removed,
    detectedAt,
  };
}
