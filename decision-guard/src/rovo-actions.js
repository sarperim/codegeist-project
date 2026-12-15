import {
  getDecisions,
  createDecision,
  updateDecision,
  getLinkedDecisionIds,
  linkDecisionToIssue,
  fetchJiraIssue,
  analyzeIssueContext,
  searchDecisions,
  checkPlanCompliance,
  getUploadedDoc,
  logAuditEvent,
  getAppSettings
} from './services/decisions';

export async function getTicketContextAction(payload) {
  const issueKey = payload?.issueKey;
  if (!issueKey) {
    return { error: 'Missing required input: issueKey (e.g. KAN-1)' };
  }
  const [decisions, settings, linkedIds, issue] = await Promise.all([
    getDecisions(),
    getAppSettings(),
    getLinkedDecisionIds(issueKey),
    fetchJiraIssue(issueKey)
  ]);
  const budget = Number(payload?.maxTokens) || settings.mcpTokenBudget || 900;
  const analysis = analyzeIssueContext(issue, decisions, linkedIds, budget);

  const servedIds = analysis.mcpContextPack.governingDecisions.map((d) => d.id);
  const hasConflicts = analysis.conflicts.length > 0;

  await logAuditEvent({
    source: 'MCP / Rovo',
    tool: 'get-ticket-context',
    issueKey,
    status: hasConflicts ? 'BLOCKED' : 'PASS',
    decisionIds: servedIds,
    summary: hasConflicts
      ? `Served ${servedIds.length} active decision(s) + ${analysis.conflicts.length} conflict alert(s) for ${issueKey}.`
      : `Served ${servedIds.length} active governing decision(s) for ${issueKey}.`
  });

  return {
    mcpContextPack: analysis.mcpContextPack,
    suggestedDecisions: analysis.suggestedDecisions.map((s) => ({
      id: s.decision.id,
      title: s.decision.title,
      category: s.decision.category,
      matchedKeywords: s.matchedKeywords
    })),
    totalActiveDecisionsInHub: decisions.filter((d) => d.status === 'Active').length
  };
}

export async function searchDecisionsAction(payload) {
  const query = payload?.query || '';
  const category = payload?.category || 'ALL';
  console.log('[DecisionGuard Rovo] searchDecisionsAction:', { query, category });

  const allDecisions = await getDecisions();
  const matched = await searchDecisions(query, category);

  // If keyword filter returned 0 matches (e.g., Turkish/English synonym mismatch like "galeri" vs "dealer"),
  // return all decisions so Rovo's LLM can match semantically without ever missing a governing rule!
  const finalResults = matched.length > 0 ? matched : allDecisions;

  await logAuditEvent({
    source: 'MCP / Rovo',
    tool: 'search-decisions',
    status: 'SYNCED',
    decisionIds: finalResults.slice(0, 6).map((d) => d.id),
    summary: `Searched decisions for "${query || 'all'}" (${matched.length} direct, ${finalResults.length} returned to agent).`
  });

  return {
    count: finalResults.length,
    directMatches: matched.length,
    fallbackAllReturned: matched.length === 0 && allDecisions.length > 0,
    decisions: finalResults
  };
}

export async function checkPlanComplianceAction(payload) {
  const proposedPlan = payload?.proposedPlan || '';
  const issueKey = payload?.issueKey || '';
  if (!proposedPlan.trim()) {
    return { error: 'Missing required input: proposedPlan' };
  }
  const result = await checkPlanCompliance(issueKey, proposedPlan);
  await logAuditEvent({
    source: 'MCP / Rovo',
    tool: 'check-plan-compliance',
    issueKey: issueKey || null,
    status: result.compliant ? 'PASS' : 'BLOCKED',
    decisionIds: result.compliant
      ? result.applicableDecisions.map((d) => d.id)
      : result.violations.map((v) => v.decisionId),
    summary: result.compliant
      ? `Plan verified COMPLIANT against ${result.applicableDecisions.length} active decision(s).`
      : `Plan BLOCKED: ${result.violationCount} violation(s) detected before coding.`
  });
  return result;
}

export async function linkDecisionAction(payload) {
  const issueKey = payload?.issueKey;
  const decisionId = payload?.decisionId;
  if (!issueKey || !decisionId) {
    return { error: 'Both issueKey and decisionId are required.' };
  }
  const linkedIds = await linkDecisionToIssue(issueKey, decisionId);
  await logAuditEvent({
    source: 'MCP / Rovo',
    tool: 'link-decision-to-ticket',
    issueKey,
    status: 'SYNCED',
    decisionIds: [decisionId],
    summary: `Agent linked ${decisionId} to ${issueKey}.`
  });
  return {
    success: true,
    issueKey,
    linkedDecisionIds: linkedIds
  };
}

export async function saveDecisionAction(payload) {
  if (!payload?.title || !payload?.summary) {
    return { error: 'Both title and summary are required to save a decision.' };
  }
  const created = await createDecision({
    id: payload.id,
    title: payload.title,
    category: payload.category || 'Architecture',
    status: payload.status || 'Active',
    summary: payload.summary,
    tags: payload.tags || '',
    dos: payload.dos || '',
    donts: payload.donts || '',
    forbiddenTerms: payload.forbiddenTerms || ''
  });
  await logAuditEvent({
    source: 'Rovo AI',
    tool: 'save-decision',
    status: 'SYNCED',
    decisionIds: [created.id],
    summary: `Rovo extracted & saved ${created.id}: ${created.title}.`
  });
  return {
    success: true,
    savedDecision: created
  };
}

export async function updateDecisionAction(payload) {
  if (!payload?.decisionId) {
    return { error: 'Missing required input: decisionId (e.g. SEC-001)' };
  }
  const res = await updateDecision(payload.decisionId, {
    title: payload.title,
    category: payload.category,
    summary: payload.summary,
    tags: payload.tags,
    dos: payload.dos,
    donts: payload.donts,
    forbiddenTerms: payload.forbiddenTerms
  });
  return res;
}

export async function getUploadedDocAction(payload) {
  const docId = payload?.docId;
  if (!docId) {
    return { error: 'Missing required input: docId' };
  }
  const doc = await getUploadedDoc(docId);
  if (!doc) {
    return { error: `Document ${docId} not found.` };
  }
  return doc;
}
