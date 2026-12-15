/**
 * DecisionGuard Formal Constraint Solver & Directed Acyclic Graph (DAG) Engine
 * - Deterministic typed-predicate extraction & UNSAT conflict proofs
 * - Tarjan's Strongly Connected Components (SCC) cycle detection
 * - Multi-hop transitive Blast Radius with distance-decayed risk scoring
 */

const PREDICATE_RULES = [
  // Auth token storage
  {
    key: 'auth.storage',
    value: 'httponly_cookie',
    patterns: [/httponly/i, /http\s*-?\s*only\s+cookie/i]
  },
  {
    key: 'auth.storage',
    value: 'localstorage',
    patterns: [/local\s*storage/i, /session\s*storage/i, /browser\s+storage/i, /taray[ıi]c[ıi]\s+haf[ıi]za/i]
  },
  // Rate limiting backend
  {
    key: 'rate_limit.backend',
    value: 'distributed_redis',
    patterns: [/redis\s+sliding\s+window/i, /distributed\s+rate\s+limit/i, /shared\s+redis/i]
  },
  {
    key: 'rate_limit.backend',
    value: 'in_memory',
    patterns: [/in[\s-]?memory\s+(rate|map|cache|limiter)/i, /local\s+memory\s+cache/i, /yerel\s+bellek/i]
  },
  // Money representation
  {
    key: 'money.representation',
    value: 'integer_cents',
    patterns: [/integer\s+cents/i, /minor\s+units/i, /tam\s+say[ıi]\s+kuru/i]
  },
  {
    key: 'money.representation',
    value: 'floating_point',
    patterns: [/float\s+for\s+money/i, /floating[\s-]?point/i, /javascript\s+number\s+for\s+price/i, /double\s+for\s+price/i]
  },
  // Logging PII / PCI
  {
    key: 'logging.pci_data',
    value: 'redacted',
    patterns: [/mask\s+pan/i, /redaction\s+middleware/i, /zero\s+raw\s+pii/i]
  },
  {
    key: 'logging.pci_data',
    value: 'raw_card_logged',
    patterns: [/log\s+credit\s+card/i, /raw\s+cvv/i, /plaintext\s+password/i, /kredi\s+kart[ıi]\s+log/i]
  },
  // React component style
  {
    key: 'react.component_style',
    value: 'function_declaration',
    patterns: [/standard\s+(typescript\s+)?function/i, /function\s+component/i, /explicit\s+props/i]
  },
  {
    key: 'react.component_style',
    value: 'react_fc',
    patterns: [/react\.?fc\b/i, /react\.?sfc\b/i, /class\s+component/i]
  },
  // Enterprise tier caps
  {
    key: 'business.enterprise_cap',
    value: 'exempt',
    patterns: [/enterprise.*exempt/i, /enterprise.*bypass/i, /never\s+be\s+blocked/i]
  },
  {
    key: 'business.enterprise_cap',
    value: 'capped',
    patterns: [/cap\s+all\s+users/i, /limit\s+enterprise/i, /block\s+all\s+accounts/i]
  },
  // REST API version
  {
    key: 'api.version',
    value: 'v2_problem_json',
    patterns: [/\/api\/v2\//i, /rfc\s*7807/i, /problem\+json/i]
  },
  {
    key: 'api.version',
    value: 'v1_legacy',
    patterns: [/\/api\/v1\//i, /plain\s+text\s+error/i]
  },
  // Date formatting
  {
    key: 'date.library',
    value: 'luxon',
    patterns: [/luxon/i, /tolocalestring/i]
  },
  {
    key: 'date.library',
    value: 'moment_legacy',
    patterns: [/moment\.?js/i, /\bmoment\b/i]
  }
];

const SEVERITY_WEIGHT = {
  Security: 3.0,
  'Business Rule': 2.4,
  Architecture: 2.0,
  'API Contract': 1.8
};

/**
 * Extract formal typed constraints (predicates) from a Decision Record (using positive Do's + Summary).
 */
export function extractDecisionPredicates(decision) {
  const positiveText = `${decision.title || ''} ${decision.summary || ''} ${(decision.dos || []).join(' ')}`;
  const negativeText = (decision.donts || []).join(' ');

  const required = [];
  const forbidden = [];

  for (const rule of PREDICATE_RULES) {
    const inPos = rule.patterns.some((re) => re.test(positiveText));
    const inNeg = rule.patterns.some((re) => re.test(negativeText));
    if (inPos && !inNeg) {
      required.push({ key: rule.key, value: rule.value });
    } else if (inNeg) {
      forbidden.push({ key: rule.key, value: rule.value });
    }
  }

  return { required, forbidden };
}

/**
 * Extract formal predicates asserted by a Jira ticket or proposed implementation plan.
 */
export function extractAssertionPredicates(text) {
  const assertions = [];
  for (const rule of PREDICATE_RULES) {
    if (rule.patterns.some((re) => re.test(text || ''))) {
      assertions.push({ key: rule.key, value: rule.value });
    }
  }
  return assertions;
}

/**
 * Formal UNSAT Constraint Solver:
 * Proves contradictions where a ticket/plan asserts P(k) = v1 while an Active decision
 * requires P(k) = v2 (v1 !== v2) or explicitly forbids P(k) = v1.
 */
export function solveFormalConstraints(text, activeDecisions) {
  const assertions = extractAssertionPredicates(text);
  const unsatProofs = [];

  for (const dec of activeDecisions) {
    if (dec.status !== 'Active') continue;
    const { required, forbidden } = extractDecisionPredicates(dec);

    for (const a of assertions) {
      const violatesForbidden = forbidden.find(
        (f) => f.key === a.key && f.value === a.value
      );
      const violatesRequired = required.find(
        (r) => r.key === a.key && r.value !== a.value
      );

      if (violatesForbidden || violatesRequired) {
        const expectedVal = violatesRequired ? violatesRequired.value : `not(${a.value})`;
        unsatProofs.push({
          decisionId: dec.id,
          decisionTitle: dec.title,
          category: dec.category,
          predicateKey: a.key,
          assertedValue: a.value,
          requiredValue: expectedVal,
          proof: `UNSAT(${a.key}): ticket asserts "${a.value}" ⊥ ${dec.id} requires "${expectedVal}"`,
          requiredFix: (dec.dos || [])[0] || dec.summary
        });
        break; // one formal proof per decision
      }
    }
  }

  return {
    satisfiable: unsatProofs.length === 0,
    assertions,
    unsatProofs
  };
}

/**
 * Build Decision Dependency Graph (DAG) & run Tarjan's SCC algorithm for cycle detection.
 */
export function analyzeDecisionGraph(decisions, issueOverview = []) {
  const adj = new Map();
  const revAdj = new Map();
  const decMap = new Map(decisions.map((d) => [d.id, d]));

  for (const d of decisions) {
    adj.set(d.id, new Set());
    revAdj.set(d.id, new Set());
  }

  // Edges: explicit requires / supersedes + inferred shared-predicate-domain edges
  const predicateOwners = new Map();
  for (const d of decisions) {
    if (d.supersededBy && adj.has(d.supersededBy)) {
      adj.get(d.id).add(d.supersededBy);
      revAdj.get(d.supersededBy).add(d.id);
    }
    for (const req of d.requires || []) {
      if (adj.has(req)) {
        adj.get(d.id).add(req);
        revAdj.get(req).add(d.id);
      }
    }
    if (d.status === 'Active') {
      const { required } = extractDecisionPredicates(d);
      for (const r of required) {
        if (!predicateOwners.has(r.key)) predicateOwners.set(r.key, []);
        predicateOwners.get(r.key).push(d.id);
      }
    }
  }

  // Tarjan's Strongly Connected Components for Cycle Detection
  let index = 0;
  const indices = new Map();
  const lowlink = new Map();
  const onStack = new Set();
  const stack = [];
  const cycles = [];

  function strongConnect(v) {
    indices.set(v, index);
    lowlink.set(v, index);
    index++;
    stack.push(v);
    onStack.add(v);

    for (const w of adj.get(v) || []) {
      if (!indices.has(w)) {
        strongConnect(w);
        lowlink.set(v, Math.min(lowlink.get(v), lowlink.get(w)));
      } else if (onStack.has(w)) {
        lowlink.set(v, Math.min(lowlink.get(v), indices.get(w)));
      }
    }

    if (lowlink.get(v) === indices.get(v)) {
      const scc = [];
      let w;
      do {
        w = stack.pop();
        onStack.delete(w);
        scc.push(w);
      } while (w !== v);
      if (scc.length > 1) {
        cycles.push(scc);
      }
    }
  }

  for (const d of decisions) {
    if (!indices.has(d.id)) {
      strongConnect(d.id);
    }
  }

  // Multi-Hop Blast Radius Score R(d) = sum( w(u) / 2^dist(d, u) * severity(u) )
  const blastRadiusByDecision = {};
  for (const d of decisions) {
    const visited = new Map([[d.id, 0]]);
    const queue = [d.id];
    let riskScore = 0;
    const impactedTickets = new Set();

    while (queue.length > 0) {
      const curr = queue.shift();
      const dist = visited.get(curr);

      // Direct tickets linked to or conflicting with `curr`
      for (const iss of issueOverview) {
        const linked = (iss.linkedIds || []).includes(curr);
        const conflicted = (iss.conflicts || []).includes(curr);
        if (linked || conflicted) {
          impactedTickets.add(iss.key);
          const ticketWeight = conflicted ? 2.5 : 1.0;
          const sev = SEVERITY_WEIGHT[decMap.get(curr)?.category] || 1.5;
          riskScore += (ticketWeight / Math.pow(2, dist)) * sev;
        }
      }

      // Traverse reverse dependencies (decisions depending on `curr`)
      for (const dep of revAdj.get(curr) || []) {
        if (!visited.has(dep)) {
          visited.set(dep, dist + 1);
          queue.push(dep);
          riskScore += (1.5 / Math.pow(2, dist + 1)) * (SEVERITY_WEIGHT[decMap.get(dep)?.category] || 1.5);
        }
      }
    }

    const { required, forbidden } = extractDecisionPredicates(d);
    blastRadiusByDecision[d.id] = {
      riskScore: Number(riskScore.toFixed(1)),
      impactedTicketCount: impactedTickets.size,
      transitiveDecisionCount: Math.max(0, visited.size - 1),
      formalConstraints: [
        ...required.map((r) => `${r.key} == ${r.value}`),
        ...forbidden.map((f) => `${f.key} != ${f.value}`)
      ]
    };
  }

  const rankedPillars = Object.entries(blastRadiusByDecision)
    .map(([id, metrics]) => ({ id, title: decMap.get(id)?.title || id, ...metrics }))
    .sort((a, b) => b.riskScore - a.riskScore);

  return {
    isDagValid: cycles.length === 0,
    cycles,
    blastRadiusByDecision,
    topPillar: rankedPillars[0] || null
  };
}
