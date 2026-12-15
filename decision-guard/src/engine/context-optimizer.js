/**
 * DecisionGuard BM25 + 0/1 Knapsack Dynamic Programming MCP Context Compiler
 * - Exact Okapi BM25 scoring (k1 = 1.5, b = 0.75) with corpus IDF weighting
 * - Exact Bottom-Up 0/1 Knapsack DP optimizer to maximize relevance*severity under token budget B
 * - Quantifies exact Token Compression Ratio for MCP telemetry
 */

const K1 = 1.5;
const B = 0.75;
const TOKEN_BUCKET = 10; // quantize token weights to 10-token steps for fast O(N*B) DP

const SEVERITY_MULTIPLIER = {
  Security: 1.6,
  'Business Rule': 1.35,
  Architecture: 1.2,
  'API Contract': 1.15
};

const STOP = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'must', 'should',
  'will', 'have', 'into', 'when', 'where', 'what', 'which', 'about',
  'using', 'used', 'only', 'every', 'are', 'not', 'all', 'use', 'add'
]);

export function tokenize(text) {
  return (text || '')
    .toLowerCase()
    .split(/[^a-z0-9_]+/)
    .filter((t) => t.length >= 2 && !STOP.has(t));
}

export function estimateTokens(value) {
  const str = typeof value === 'string' ? value : JSON.stringify(value || '');
  return Math.max(1, Math.ceil(str.length / 4));
}

function decisionDocumentText(dec) {
  return [
    dec.id,
    dec.title,
    dec.category,
    dec.summary,
    ...(dec.tags || []),
    ...(dec.dos || []),
    ...(dec.donts || []),
    ...(dec.forbiddenTerms || [])
  ].join(' ');
}

/**
 * Okapi BM25 Scoring across the entire Decision corpus.
 */
export function scoreDecisionsBM25(queryText, decisions) {
  const active = decisions.filter((d) => d.status === 'Active');
  const N = active.length;
  if (N === 0) return [];

  const queryTokens = Array.from(new Set(tokenize(queryText)));
  const docs = active.map((dec) => {
    const tokens = tokenize(decisionDocumentText(dec));
    const tf = new Map();
    for (const t of tokens) {
      tf.set(t, (tf.get(t) || 0) + 1);
    }
    return { dec, len: tokens.length, tf };
  });

  const avgdl = docs.reduce((acc, d) => acc + d.len, 0) / N || 1;

  // Document frequency across corpus
  const df = new Map();
  for (const qt of queryTokens) {
    let count = 0;
    for (const d of docs) {
      if (d.tf.has(qt)) count++;
    }
    df.set(qt, count);
  }

  const scored = docs.map(({ dec, len, tf }) => {
    let bm25 = 0;
    const matchedTerms = [];

    for (const qt of queryTokens) {
      const freq = tf.get(qt) || 0;
      if (freq === 0) continue;
      const docFreq = df.get(qt) || 0;
      const idf = Math.log((N - docFreq + 0.5) / (docFreq + 0.5) + 1);
      const tfNorm = (freq * (K1 + 1)) / (freq + K1 * (1 - B + B * (len / avgdl)));
      bm25 += idf * tfNorm;
      matchedTerms.push(qt);
    }

    const sevMult = SEVERITY_MULTIPLIER[dec.category] || 1.0;
    return {
      decision: dec,
      bm25: Number(bm25.toFixed(3)),
      utility: Number((bm25 * sevMult).toFixed(3)),
      matchedTerms: matchedTerms.slice(0, 5),
      tokenCost: estimateTokens({
        id: dec.id,
        title: dec.title,
        category: dec.category,
        summary: dec.summary,
        dos: dec.dos,
        donts: dec.donts
      })
    };
  });

  return scored.sort((a, b) => b.utility - a.utility);
}

/**
 * 0/1 Knapsack Dynamic Programming Context Compiler:
 * - Mandatory items: any decision with an active conflict (UNSAT) is always included.
 * - Optional items: linked + BM25-relevant Active decisions optimized via DP to maximize
 *   total utility within remaining token budget `maxTokens`.
 */
export function compileOptimalMcpPack({
  issue,
  allDecisions,
  linkedIds,
  conflicts,
  unsatProofs,
  maxTokens = 900
}) {
  const queryText = `${issue.summary || ''} ${issue.description || ''} ${(issue.labels || []).join(' ')}`;
  const bm25Scored = scoreDecisionsBM25(queryText, allDecisions);
  const linkedSet = new Set(linkedIds || []);
  const conflictIdSet = new Set((conflicts || []).map((c) => c.decisionId));

  const corpusTokens = estimateTokens(allDecisions);
  const issueTokens = estimateTokens({
    key: issue.key,
    summary: issue.summary,
    description: issue.description
  });

  const mandatory = [];
  const candidates = [];

  for (const item of bm25Scored) {
    const isConflict = conflictIdSet.has(item.decision.id);
    const isLinked = linkedSet.has(item.decision.id);

    if (isConflict) {
      mandatory.push({ ...item, reason: 'MANDATORY_CONFLICT' });
    } else if (isLinked || item.bm25 > 0) {
      // Linked decisions receive a priority utility boost in the knapsack objective
      const boostedUtility = isLinked ? Math.max(item.utility, 1.0) + 3.0 : item.utility;
      candidates.push({
        ...item,
        utility: Number(boostedUtility.toFixed(3)),
        reason: isLinked ? 'LINKED' : 'BM25_RETRIEVED'
      });
    }
  }

  const mandatoryTokens = mandatory.reduce((s, m) => s + m.tokenCost, 0);
  const remainingTokens = Math.max(0, maxTokens - issueTokens - mandatoryTokens);
  const capacity = Math.floor(remainingTokens / TOKEN_BUCKET);

  // Bottom-up 0/1 Knapsack DP
  const n = candidates.length;
  const selectedOptional = [];

  if (n > 0 && capacity > 0) {
    const dp = Array.from({ length: n + 1 }, () => new Float64Array(capacity + 1));

    for (let i = 1; i <= n; i++) {
      const weight = Math.max(1, Math.ceil(candidates[i - 1].tokenCost / TOKEN_BUCKET));
      const val = candidates[i - 1].utility;

      for (let w = 0; w <= capacity; w++) {
        dp[i][w] = dp[i - 1][w];
        if (weight <= w) {
          const take = dp[i - 1][w - weight] + val;
          if (take > dp[i][w]) {
            dp[i][w] = take;
          }
        }
      }
    }

    // Reconstruct optimal subset
    let w = capacity;
    for (let i = n; i >= 1; i--) {
      if (dp[i][w] !== dp[i - 1][w]) {
        selectedOptional.push(candidates[i - 1]);
        const weight = Math.max(1, Math.ceil(candidates[i - 1].tokenCost / TOKEN_BUCKET));
        w -= weight;
      }
    }
  }

  const chosen = [...mandatory, ...selectedOptional.reverse()];
  const supersededExcluded = allDecisions
    .filter((d) => d.status !== 'Active')
    .map((d) => d.id);

  const governingDecisions = chosen.map((c) => ({
    id: c.decision.id,
    title: c.decision.title,
    category: c.decision.category,
    bm25Score: c.bm25,
    selectionMode: c.reason,
    summary: c.decision.summary,
    dos: c.decision.dos,
    donts: c.decision.donts
  }));

  const packBody = {
    schema: 'decision-guard.mcp.context-pack/v2',
    issue: {
      key: issue.key,
      summary: issue.summary,
      description: issue.description,
      labels: issue.labels,
      status: issue.status
    },
    governingDecisions,
    unsatProofs: unsatProofs || [],
    conflictAlerts: conflicts || [],
    excludedSupersededIds: supersededExcluded,
    agentInstructions:
      (conflicts || []).length > 0
        ? 'STOP: Formal UNSAT / conflict alerts detected. Resolve all conflicts before writing code.'
        : 'Follow all governingDecisions strictly when implementing this ticket.'
  };

  const compiledTokens = estimateTokens(packBody);
  const rawSavings =
    corpusTokens > 0 ? Math.max(0, ((corpusTokens - compiledTokens) / corpusTokens) * 100) : 0;

  return {
    mcpContextPack: {
      ...packBody,
      optimizationTelemetry: {
        algorithm: 'BM25(k1=1.5,b=0.75) + 0/1-Knapsack-DP + Formal-UNSAT-Solver',
        tokenBudget: maxTokens,
        corpusTokens,
        compiledTokens,
        tokenSavingsPct: Number(rawSavings.toFixed(1)),
        decisionsEvaluated: allDecisions.length,
        decisionsSelected: governingDecisions.length
      }
    },
    bm25ScoresById: Object.fromEntries(bm25Scored.map((s) => [s.decision.id, s.bm25]))
  };
}
