import type { MatchedDocResult } from './types';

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
