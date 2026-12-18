import { STOP_WORDS } from '../../shared/constants';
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
  'localstorage',
  'local storage',
];

const NEGATION_OR_MIGRATION_REGEX =
  /\b(migrate\s+(?:away\s+from|off|from|legacy)|replace|replacing|remove|removing|drop|dropping|eliminate|eliminating|ban|banning|forbid|avoid|avoiding|do\s+not|don't|must\s+not|never|no\s+longer|deprecate|deprecating|without|stop\s+using|instead\s+of|kaldır|kaldir|kullanma|yasakla|yerine)\b/i;

/**
 * Conditional prohibition clauses (e.g., "do not process webhook before HMAC")
 * constrain ordering/preconditions rather than banning the subject technology itself.
 */
const CONDITIONAL_PROHIBITION_REGEX =
  /\b(before|without|unless|until|when\s+not)\b/i;

/**
 * Logging / error-leak prohibitions (e.g., "do not leak stack traces in HTTP errors")
 * restrict output content rather than banning the surrounding domain nouns.
 */
const OUTPUT_LEAK_PROHIBITION_REGEX =
  /\b(leak|log\s+or\s+store\s+raw|stack\s+traces?|unhandled\s+errors?)\b/i;

/**
 * Generic verbs, adjectives, and domain scaffolding nouns excluded from dynamic
 * cross-document phrase conflict matching to avoid noisy false positives.
 */
const GENERIC_CONFLICT_WORDS = new Set<string>([
  'access', 'action', 'actions', 'add', 'added', 'adding', 'all', 'allow', 'always',
  'any', 'api', 'apis', 'app', 'application', 'applications', 'audit', 'auth',
  'backend', 'based', 'billing', 'body', 'build', 'call', 'calls', 'cancellation',
  'change', 'changes', 'check', 'checks', 'client', 'clients', 'code', 'codebase',
  'compliance', 'config', 'configuration', 'controller', 'controllers', 'create',
  'created', 'customer', 'customers', 'data', 'database', 'default', 'delete',
  'deleting', 'deliveries', 'delivery', 'depend', 'deploy', 'detail', 'details',
  'dev', 'direct', 'directly', 'distributed', 'doc', 'docs', 'document', 'domain',
  'duplicate', 'email', 'enable', 'end', 'endpoint', 'endpoints', 'enforce',
  'ensure', 'error', 'errors', 'event', 'events', 'every', 'exact', 'execute',
  'expose', 'exposing', 'extension', 'external', 'fail', 'failure', 'field',
  'fields', 'file', 'files', 'follow', 'following', 'format', 'frontend', 'gateway',
  'grace', 'guardrail', 'guardrails', 'handle', 'handler', 'handlers', 'header',
  'headers', 'http', 'https', 'id', 'ids', 'immediately', 'implement',
  'implementation', 'import', 'include', 'incoming', 'input', 'inputs', 'inside',
  'instance', 'instantiate', 'internal', 'introduce', 'invalid', 'issue', 'issues',
  'json', 'keep', 'key', 'keys', 'leak', 'legacy', 'level', 'limit', 'line', 'log',
  'logging', 'logs', 'make', 'message', 'messages', 'metadata', 'method', 'methods',
  'minute', 'minutes', 'mode', 'model', 'module', 'modules', 'mutate', 'mutation',
  'mutations', 'name', 'never', 'new', 'newly', 'non', 'only', 'operation',
  'operations', 'output', 'package', 'page', 'pages', 'parameterized', 'parsing',
  'path', 'paths', 'pattern', 'payload', 'payloads', 'payment', 'period', 'persist',
  'pii', 'policy', 'post', 'prefix', 'process', 'production', 'project', 'provider',
  'providers', 'public', 'queries', 'query', 'rather', 'raw', 'read', 'reads',
  'record', 'records', 'remove', 'repo', 'repositories', 'repository', 'request',
  'requests', 'require', 'required', 'response', 'responses', 'result', 'results',
  'return', 'returning', 'route', 'routes', 'rule', 'rules', 'run', 'schema',
  'secret', 'secrets', 'security', 'send', 'serve', 'server', 'service', 'services',
  'set', 'shall', 'signature', 'single', 'standard', 'state', 'status', 'store',
  'storing', 'string', 'subscription', 'subscriptions', 'succeeds', 'system',
  'table', 'tables', 'target', 'team', 'test', 'tests', 'text', 'throw', 'ticket',
  'tickets', 'time', 'timestamp', 'title', 'token', 'tokens', 'trace', 'traces',
  'tracing', 'transition', 'transitions', 'type', 'types', 'under', 'unhandled',
  'uniform', 'unique', 'update', 'url', 'urls', 'used', 'user', 'users', 'valid',
  'validation', 'value', 'values', 'verification', 'verify', 'version', 'webhook',
  'webhooks', 'within', 'write', 'writes',
]);

/**
 * Strips non-architectural idioms (e.g., "data at rest", "session timeout")
 * before polarity/phrase extraction so they do not trigger false positives.
 */
export function sanitizeForPolarityCheck(text: string): string {
  return text
    .replace(/\b(?:at|in)\s+rest\b/gi, ' ')
    .replace(
      /\bsessions?\s+(?:timeout|expiry|expiration|duration|ttl|idle|lifetime|window|limit)\b/gi,
      ' '
    );
}

function escapeRegex(value: string): string {
  return value.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&');
}

function buildEffectivePolarityTerms(customConflictTerms?: string[]): string[] {
  if (!customConflictTerms || customConflictTerms.length === 0) {
    return POLARITY_TERMS;
  }
  const merged = new Set(POLARITY_TERMS);
  for (const term of customConflictTerms) {
    const clean = term.trim().toLowerCase();
    if (clean.length >= 2) {
      merged.add(clean);
    }
  }
  return Array.from(merged);
}

function findAffirmativelyMentionedTerms(issueText: string, forbiddenTerms: Set<string>): string[] {
  if (!issueText.trim() || forbiddenTerms.size === 0) {
    return [];
  }
  const segments = sanitizeForPolarityCheck(issueText)
    .split(/[\n.!?;]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const violated = new Set<string>();
  for (const term of forbiddenTerms) {
    const termRegex = new RegExp(`\\b${escapeRegex(term)}\\b`, 'i');
    const hasAffirmativeMention = segments.some(
      (segment) => termRegex.test(segment) && !NEGATION_OR_MIGRATION_REGEX.test(segment)
    );
    if (hasAffirmativeMention) {
      violated.add(term);
    }
  }
  return Array.from(violated);
}

function extractTerms(rules: string[], polarityTerms: string[]): Set<string> {
  const joined = sanitizeForPolarityCheck(rules.join(' '));
  const found = new Set<string>();
  for (const term of polarityTerms) {
    const regex = new RegExp(`\\b${escapeRegex(term)}\\b`, 'i');
    if (regex.test(joined)) {
      found.add(term);
    }
  }
  return found;
}

/**
 * Extracts salient technical/domain unigrams and bigrams from a rule string
 * for dynamic polarity matching beyond the built-in term dictionary.
 */
export function extractKeyPhrases(rule: string): Set<string> {
  const sanitized = sanitizeForPolarityCheck(rule)
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/\/[a-z0-9_/*.-]+/gi, ' ');

  const rawTokens = sanitized
    .toLowerCase()
    .split(/[^a-z0-9-]+/)
    .map((t) => t.replace(/^-+|-+$/g, ''))
    .filter(Boolean);

  const phrases = new Set<string>();
  const keptFlags: boolean[] = [];

  for (const token of rawTokens) {
    const isSalient =
      token.length >= 3 &&
      !/^\d+[a-z]*$/.test(token) &&
      !STOP_WORDS.has(token) &&
      !GENERIC_CONFLICT_WORDS.has(token);
    keptFlags.push(isSalient);
    if (isSalient) {
      phrases.add(token);
    }
  }

  for (let i = 0; i < rawTokens.length - 1; i += 1) {
    if (keptFlags[i] && keptFlags[i + 1]) {
      phrases.add(`${rawTokens[i]} ${rawTokens[i + 1]}`);
    }
  }

  return phrases;
}

function extractDynamicPhrases(
  rules: string[],
  isProhibitionSide: boolean
): Set<string> {
  const found = new Set<string>();
  for (const rule of rules) {
    if (
      isProhibitionSide &&
      (CONDITIONAL_PROHIBITION_REGEX.test(rule) ||
        OUTPUT_LEAK_PROHIBITION_REGEX.test(rule))
    ) {
      continue;
    }
    for (const phrase of extractKeyPhrases(rule)) {
      found.add(phrase);
    }
  }
  return found;
}

function collapseRedundantPhrases(terms: string[]): string[] {
  const unique = Array.from(new Set(terms));
  const bigrams = unique.filter((t) => t.includes(' '));
  return unique.filter(
    (term) =>
      term.includes(' ') ||
      !bigrams.some((bg) => bg.split(' ').includes(term))
  );
}

function collectMatchingRuleKeys(
  rules: string[],
  ruleType: 'MUST' | 'MUST_NOT',
  terms: string[]
): string[] {
  const keys: string[] = [];
  for (const rule of rules) {
    const sanitized = sanitizeForPolarityCheck(rule);
    if (
      terms.some((term) => new RegExp(`\\b${escapeRegex(term)}\\b`, 'i').test(sanitized))
    ) {
      keys.push(makeRuleKey(ruleType, rule));
    }
  }
  return keys;
}

/**
 * Multi-tier conflict detector:
 * 1. Flags DEPRECATED / SUPERSEDED linked docs.
 * 2. Detects heuristic MUST vs MUST NOT polarity contradictions across ACTIVE docs:
 *    - Known technology/project polarity terms -> HIGH severity
 *    - Dynamic shared salient unigrams/bigrams -> MEDIUM severity
 * 3. Detects direct Ticket text vs ACTIVE doc MUST NOT violations (when issueText is provided).
 * 4. Preserves valid Rovo-detected semantic conflicts whose pages remain linked (unless resolved).
 */
export function detectConflicts(
  docs: MatchedDocResult[],
  existingRovoConflicts: ConflictAlert[] = [],
  disabledRules?: Record<string, string[]>,
  resolvedConflictIds?: string[],
  issueText?: string,
  customConflictTerms?: string[]
): ConflictAlert[] {
  const alerts: ConflictAlert[] = [];
  const seenIds = new Set<string>();
  const linkedPageIds = new Set(docs.map((d) => d.pageId));
  const resolvedSet = new Set(resolvedConflictIds ?? []);
  const polarityTerms = buildEffectivePolarityTerms(customConflictTerms);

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
      const pair = [docA.pageId, docB.pageId].sort();
      const id = `heuristic:${pair.join(':')}`;
      if (seenIds.has(id) || resolvedSet.has(id)) {
        continue;
      }

      const effA = getEffectiveDocRules(docA, disabledRules);
      const effB = getEffectiveDocRules(docB, disabledRules);

      // Tier A: Built-in tech dictionary + project-configured conflictTerms (HIGH)
      const aMust = extractTerms(effA.activeMust, polarityTerms);
      const aMustNot = extractTerms(effA.activeMustNot, polarityTerms);
      const bMust = extractTerms(effB.activeMust, polarityTerms);
      const bMustNot = extractTerms(effB.activeMustNot, polarityTerms);

      const highClashesAB: string[] = [];
      for (const term of aMust) {
        if (bMustNot.has(term)) {
          highClashesAB.push(term);
        }
      }
      const highClashesBA: string[] = [];
      for (const term of bMust) {
        if (aMustNot.has(term)) {
          highClashesBA.push(term);
        }
      }

      // Tier B: Dynamic shared salient phrases outside the dictionary (MEDIUM)
      const dynAMust = extractDynamicPhrases(effA.activeMust, false);
      const dynAMustNot = extractDynamicPhrases(effA.activeMustNot, true);
      const dynBMust = extractDynamicPhrases(effB.activeMust, false);
      const dynBMustNot = extractDynamicPhrases(effB.activeMustNot, true);

      const dynClashesAB: string[] = [];
      for (const phrase of dynAMust) {
        if (dynBMustNot.has(phrase)) {
          dynClashesAB.push(phrase);
        }
      }
      const dynClashesBA: string[] = [];
      for (const phrase of dynBMust) {
        if (dynAMustNot.has(phrase)) {
          dynClashesBA.push(phrase);
        }
      }

      const hasHigh = highClashesAB.length > 0 || highClashesBA.length > 0;
      const clashesAB = hasHigh ? highClashesAB : collapseRedundantPhrases(dynClashesAB);
      const clashesBA = hasHigh ? highClashesBA : collapseRedundantPhrases(dynClashesBA);
      const allClashes = collapseRedundantPhrases([...clashesAB, ...clashesBA]);

      if (allClashes.length > 0) {
        seenIds.add(id);
        const uniqueTerms = allClashes.slice(0, 5).join(', ');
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
          severity: hasHigh ? 'HIGH' : 'MEDIUM',
          pageIds: pair,
          summary: `Conflicting MUST vs MUST NOT rules around (${uniqueTerms}) between "${docA.title}" and "${docB.title}".`,
          recommendation: hasHigh
            ? 'Pause implementation and ask a tech lead/architect to clarify which ADR takes precedence for this ticket.'
            : 'Review both specifications with a tech lead to confirm whether these opposing constraints apply to the same scope.',
          detectedBy: 'HEURISTIC',
          conflictingRuleKeys: {
            [docA.pageId]: keysA,
            [docB.pageId]: keysB,
          },
        });
      }
    }
  }

  // 3. Heuristic Ticket text vs ACTIVE doc MUST NOT check
  if (issueText && issueText.trim().length > 0) {
    for (const doc of activeDocs) {
      const id = `heuristic:ticket:${doc.pageId}`;
      if (seenIds.has(id) || resolvedSet.has(id)) {
        continue;
      }
      const eff = getEffectiveDocRules(doc, disabledRules);
      const forbiddenTerms = extractTerms(eff.activeMustNot, polarityTerms);
      const violatedTerms = findAffirmativelyMentionedTerms(issueText, forbiddenTerms);
      if (violatedTerms.length > 0) {
        seenIds.add(id);
        const matchingKeys = collectMatchingRuleKeys(
          eff.activeMustNot,
          'MUST_NOT',
          violatedTerms
        );
        alerts.push({
          id,
          severity: 'HIGH',
          pageIds: [doc.pageId],
          summary: `Ticket proposes (${violatedTerms.join(', ')}) which violates MUST NOT rules in "${doc.title}".`,
          recommendation: `Align this ticket with "${doc.title}" or request a documented rule waiver from an architect before implementation.`,
          detectedBy: 'HEURISTIC',
          conflictingRuleKeys: {
            [doc.pageId]: matchingKeys,
          },
        });
      }
    }
  }

  // 4. Preserve Rovo semantic conflicts if their referenced pages are still linked and not resolved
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
