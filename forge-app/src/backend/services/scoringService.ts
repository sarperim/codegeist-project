import {
  MAX_CHECKS_PER_DOC,
  MAX_RULE_LENGTH,
  MAX_RULES_PER_DOC,
  STOP_WORDS,
} from '../../shared/constants';
import type {
  ConfluenceCandidate,
  DocType,
  JiraIssueData,
  LifecycleStatus,
  LinkSource,
  MatchedDocResult,
} from '../../shared/types';

function stemToken(token: string): string {
  if (token.length >= 5 && token.endsWith('ies')) {
    return `${token.slice(0, -3)}y`;
  }
  if (
    token.length >= 5 &&
    token.endsWith('s') &&
    !token.endsWith('ss') &&
    !token.endsWith('us') &&
    !token.endsWith('is')
  ) {
    return token.slice(0, -1);
  }
  return token;
}

export function tokenize(text: string): string[] {
  if (!text) {
    return [];
  }
  const rawTokens = text
    .toLowerCase()
    .split(/[^a-z0-9-]+/)
    .map((t) => t.replace(/^-+|-+$/g, ''));

  return rawTokens
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t))
    .map(stemToken);
}

export function classifyDocType(title: string, labels: string[]): DocType {
  const lowerLabels = labels.map((l) => l.toLowerCase());
  if (
    lowerLabels.includes('security') ||
    lowerLabels.includes('security-policy') ||
    lowerLabels.includes('compliance') ||
    lowerLabels.includes('soc2') ||
    lowerLabels.includes('privacy') ||
    /\b(security|compliance|privacy)\b/i.test(title)
  ) {
    return 'SECURITY';
  }
  if (
    lowerLabels.includes('ba-spec') ||
    lowerLabels.includes('ba') ||
    lowerLabels.includes('prd') ||
    lowerLabels.includes('functional-spec') ||
    lowerLabels.includes('requirements') ||
    lowerLabels.includes('acceptance-criteria') ||
    /^(BA|PRD)[-_\s]?\d+/i.test(title) ||
    /\b(prd|functional spec)\b/i.test(title)
  ) {
    return 'BA_SPEC';
  }
  if (
    lowerLabels.includes('adr') ||
    lowerLabels.includes('rfc') ||
    /^(ADR|RFC)[-_\s]?\d+/i.test(title)
  ) {
    return 'ADR';
  }
  return 'ARCHITECTURE';
}

export function detectLifecycleStatus(
  title: string,
  labels: string[],
  plainText: string
): { status: LifecycleStatus; supersededByRef?: string } {
  const lowerLabels = labels.map((l) => l.toLowerCase());
  const headerSlice = plainText.slice(0, 600);

  const supersededMatch = headerSlice.match(
    /status\s*:\s*superseded(?:\s+by\s+([A-Z]+-\d+|\d+))?/i
  );
  if (
    supersededMatch ||
    lowerLabels.includes('superseded') ||
    /\[SUPERSEDED\]/i.test(title)
  ) {
    return {
      status: 'SUPERSEDED',
      supersededByRef: supersededMatch?.[1],
    };
  }

  if (
    lowerLabels.includes('deprecated') ||
    lowerLabels.includes('obsolete') ||
    /\[DEPRECATED\]/i.test(title) ||
    /status\s*:\s*(deprecated|obsolete)/i.test(headerSlice)
  ) {
    return { status: 'DEPRECATED' };
  }

  if (
    lowerLabels.includes('draft') ||
    /\[DRAFT\]/i.test(title) ||
    /status\s*:\s*draft/i.test(headerSlice)
  ) {
    return { status: 'DRAFT' };
  }

  return { status: 'ACTIVE' };
}

function cleanRuleLine(line: string): string {
  const cleaned = line
    .replace(/^[-*•\d.)\s]+/, '')
    .replace(/^\*?\*?(MUST NOT|MUST|SHALL NOT|SHALL|DO NOT|NEVER|REQUIRED|ALWAYS)\*?\*?:?\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length <= MAX_RULE_LENGTH) {
    return cleaned;
  }
  return `${cleaned.slice(0, MAX_RULE_LENGTH - 3)}...`;
}

function runRulePass(
  lines: string[],
  negativeMatcher: (line: string) => boolean,
  positiveMatcher: (line: string) => boolean
): { mustRules: string[]; mustNotRules: string[]; truncatedRuleCount: number } {
  const mustRules: string[] = [];
  const mustNotRules: string[] = [];
  const seen = new Set<string>();
  let truncatedRuleCount = 0;

  for (const line of lines) {
    if (negativeMatcher(line)) {
      const cleaned = cleanRuleLine(line);
      const key = `NOT:${cleaned.toLowerCase()}`;
      if (cleaned && !seen.has(key)) {
        seen.add(key);
        if (mustNotRules.length < MAX_RULES_PER_DOC) {
          mustNotRules.push(cleaned);
        } else {
          truncatedRuleCount += 1;
        }
      }
    } else if (positiveMatcher(line)) {
      const cleaned = cleanRuleLine(line);
      const key = `MUST:${cleaned.toLowerCase()}`;
      if (cleaned && !seen.has(key)) {
        seen.add(key);
        if (mustRules.length < MAX_RULES_PER_DOC) {
          mustRules.push(cleaned);
        } else {
          truncatedRuleCount += 1;
        }
      }
    }
  }

  return { mustRules, mustNotRules, truncatedRuleCount };
}

export function extractRules(
  plainText: string,
  title: string
): {
  mustRules: string[];
  mustNotRules: string[];
  verificationChecks: string[];
  truncatedRuleCount: number;
} {
  const lines = plainText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length >= 12);

  // Prefer explicit uppercase RFC-2119 keywords or colon-prefixed rule lines
  // so lowercase prose ("we always try to...") does not pollute rule extraction.
  const strictNegativeRegex = /\b(MUST NOT|SHALL NOT|DO NOT|NEVER|FORBIDDEN|PROHIBITED)\b/;
  const strictPositiveRegex = /\b(MUST|SHALL|REQUIRED|ALWAYS)\b/;
  const prefixNegativeRegex =
    /^[-*•\d.)\s]*\*?\*?(?:MUST NOT|SHALL NOT|DO NOT|NEVER|FORBIDDEN|PROHIBITED)\*?\*?:/i;
  const prefixPositiveRegex = /^[-*•\d.)\s]*\*?\*?(?:MUST|SHALL|REQUIRED|ALWAYS)\*?\*?:/i;

  let extracted = runRulePass(
    lines,
    (line) => strictNegativeRegex.test(line) || prefixNegativeRegex.test(line),
    (line) => strictPositiveRegex.test(line) || prefixPositiveRegex.test(line)
  );

  // Fallback to case-insensitive extraction only when no explicit RFC-2119 keywords exist
  if (extracted.mustRules.length === 0 && extracted.mustNotRules.length === 0) {
    const looseNegativeRegex = /\b(MUST NOT|SHALL NOT|DO NOT|NEVER|FORBIDDEN|PROHIBITED)\b/i;
    const loosePositiveRegex = /\b(MUST|SHALL|REQUIRED|ALWAYS)\b/i;
    extracted = runRulePass(
      lines,
      (line) => looseNegativeRegex.test(line),
      (line) => loosePositiveRegex.test(line)
    );
  }

  const { mustRules, mustNotRules, truncatedRuleCount } = extracted;

  // Fallback for prose-heavy ADRs without explicit MUST keywords
  if (mustRules.length === 0 && mustNotRules.length === 0 && lines.length > 0) {
    const decisionIdx = lines.findIndex((l) => /^decision\b/i.test(l));
    const fallbackLine =
      decisionIdx >= 0 && lines[decisionIdx + 1] ? lines[decisionIdx + 1] : lines[0];
    if (fallbackLine) {
      mustRules.push(cleanRuleLine(`Follow ${title}: ${fallbackLine}`));
    }
  }

  const verificationChecks: string[] = [];
  for (const rule of mustRules) {
    if (verificationChecks.length < MAX_CHECKS_PER_DOC) {
      verificationChecks.push(`MUST: ${rule}`);
    }
  }
  for (const rule of mustNotRules) {
    if (verificationChecks.length < MAX_CHECKS_PER_DOC) {
      verificationChecks.push(`MUST NOT: ${rule}`);
    }
  }

  return { mustRules, mustNotRules, verificationChecks, truncatedRuleCount };
}

function buildTermFrequency(tokens: string[]): Map<string, number> {
  const tf = new Map<string, number>();
  for (const token of tokens) {
    tf.set(token, (tf.get(token) ?? 0) + 1);
  }
  return tf;
}

export function evaluateSingleCandidate(
  candidate: ConfluenceCandidate,
  source: LinkSource,
  confidence = 100,
  rationale?: string
): MatchedDocResult {
  const docType = classifyDocType(candidate.title, candidate.labels);
  const lifecycle = detectLifecycleStatus(
    candidate.title,
    candidate.labels,
    candidate.plainText
  );
  const { mustRules, mustNotRules, verificationChecks, truncatedRuleCount } = extractRules(
    candidate.plainText,
    candidate.title
  );

  return {
    pageId: candidate.pageId,
    title: candidate.title,
    spaceKey: candidate.spaceKey,
    url: candidate.url,
    docType,
    lifecycleStatus: lifecycle.status,
    supersededByRef: lifecycle.supersededByRef,
    confidence,
    source,
    rationale:
      rationale ??
      mustRules[0] ??
      mustNotRules[0] ??
      `Linked ${docType} specification (${candidate.spaceKey}).`,
    mustRules,
    mustNotRules,
    verificationChecks,
    pageVersion: candidate.pageVersion,
    truncatedRuleCount: truncatedRuleCount > 0 ? truncatedRuleCount : undefined,
    sourceChars: candidate.plainText.length > 0 ? candidate.plainText.length : undefined,
  };
}

/**
 * Deterministic BM25-inspired weighted relevance scorer (0-100 confidence).
 */
export function scoreCandidates(
  issue: JiraIssueData,
  candidates: ConfluenceCandidate[],
  minConfidence: number
): MatchedDocResult[] {
  if (candidates.length === 0) {
    return [];
  }

  // Build weighted query term vector
  const queryWeights = new Map<string, number>();
  const addWeighted = (tokens: string[], weight: number): void => {
    for (const token of tokens) {
      queryWeights.set(token, Math.max(queryWeights.get(token) ?? 0, weight));
    }
  };

  addWeighted(tokenize(issue.summary), 3.0);
  addWeighted(tokenize(issue.labels.join(' ')), 2.5);
  addWeighted(tokenize(issue.components.join(' ')), 2.5);
  addWeighted(tokenize(issue.descriptionText), 1.0);

  if (queryWeights.size === 0) {
    return [];
  }

  // Precompute corpus tokens & document frequencies
  const docsMeta = candidates.map((cand) => {
    const titleTokens = tokenize(cand.title);
    const labelTokens = tokenize(cand.labels.join(' '));
    const bodyTokens = tokenize(cand.plainText);
    const allUnique = new Set([...titleTokens, ...labelTokens, ...bodyTokens]);
    return {
      cand,
      titleSet: new Set(titleTokens),
      labelSet: new Set(labelTokens),
      bodyTf: buildTermFrequency(bodyTokens),
      bodyLen: Math.max(1, bodyTokens.length),
      allUnique,
    };
  });

  const N = docsMeta.length;
  const avgDocLen =
    docsMeta.reduce((sum, d) => sum + d.bodyLen, 0) / Math.max(1, N);

  const df = new Map<string, number>();
  for (const term of queryWeights.keys()) {
    let count = 0;
    for (const d of docsMeta) {
      if (d.allUnique.has(term)) {
        count += 1;
      }
    }
    df.set(term, count);
  }

  const k1 = 1.2;
  const b = 0.75;

  // Compute top-K query max with capped qWeight (only for terms present in corpus)
  const termMaxContributions: number[] = [];
  const idfMap = new Map<string, number>();
  for (const [term, qWeight] of queryWeights.entries()) {
    const termDf = df.get(term) ?? 0;
    const idf = Math.max(0.5, Math.log(1 + (N - termDf + 0.5) / (termDf + 0.5)));
    idfMap.set(term, idf);
    if (termDf > 0) {
      termMaxContributions.push(Math.min(2.0, qWeight) * idf);
    }
  }
  termMaxContributions.sort((aVal, bVal) => bVal - aVal);
  const topKCount = Math.min(3, termMaxContributions.length);
  const topKMax = termMaxContributions
    .slice(0, topKCount)
    .reduce((sum, v) => sum + v, 0);

  const rawScored = docsMeta.map((doc) => {
    let rawScore = 0;
    const matchedTerms: string[] = [];

    for (const [term, qWeight] of queryWeights.entries()) {
      const idf = idfMap.get(term) ?? 0;

      const freq = doc.bodyTf.get(term) ?? 0;
      let termScore = 0;
      if (freq > 0) {
        const denom = freq + k1 * (1 - b + b * (doc.bodyLen / avgDocLen));
        termScore += qWeight * idf * ((freq * (k1 + 1)) / denom);
      }
      if (doc.titleSet.has(term)) {
        termScore += qWeight * idf * 1.4;
      }
      if (doc.labelSet.has(term)) {
        termScore += qWeight * idf * 0.8;
      }

      if (termScore > 0) {
        rawScore += termScore;
        matchedTerms.push(term);
      }
    }

    const meetsTermFloor = queryWeights.size < 3 || matchedTerms.length >= 2;
    const normalized =
      meetsTermFloor && topKMax > 0
        ? Math.min(99, Math.round((rawScore / (topKMax * 0.85)) * 100))
        : 0;

    return {
      cand: doc.cand,
      confidence: normalized,
      matchedTerms: matchedTerms.slice(0, 5),
    };
  });

  return rawScored
    .filter((item) => item.confidence >= minConfidence)
    .sort((a, bScore) => bScore.confidence - a.confidence)
    .map((item) => {
      const rationale =
        item.matchedTerms.length > 0
          ? `Matched on: ${item.matchedTerms.join(', ')}`
          : 'Matched Confluence specification.';
      return evaluateSingleCandidate(
        item.cand,
        'AUTO_CQL',
        item.confidence,
        rationale
      );
    });
}
