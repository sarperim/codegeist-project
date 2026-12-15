import api from '@forge/api';

const GEMINI_MODEL = 'gemini-2.5-flash';

function getApiKey() {
  return process.env.GEMINI_API_KEY || '';
}

export function isAiEnabled() {
  return Boolean(getApiKey());
}

async function callGeminiJson(prompt) {
  const apiKey = getApiKey();
  if (!apiKey) return null;

  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await api.fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: 'application/json'
        }
      })
    });

    if (!res.ok) {
      console.error('Gemini API error:', res.status);
      return null;
    }

    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) return null;
    return JSON.parse(text);
  } catch (err) {
    console.error('Gemini semantic call failed, falling back:', err);
    return null;
  }
}

export async function aiParseMarkdown(rawText, defaultCategory = 'AUTO') {
  if (!isAiEnabled() || !rawText?.trim()) return null;

  const prompt = `You are a Staff Software Architect & Business Analyst.
Extract every distinct Architecture Decision (ADR), Business Rule, Security Constraint, or API Contract from the following document (even if it is unstructured, messy, or written in any language).

Return strictly a JSON array of objects with this exact schema:
[
  {
    "id": "optional explicit ID like SEC-001 or ADR-003 if present, else empty string",
    "title": "concise clear title",
    "category": "one of: Architecture, Security, Business Rule, API Contract (prefer ${defaultCategory === 'AUTO' ? 'auto-detected' : defaultCategory})",
    "status": "Active or Superseded",
    "summary": "1-2 sentence explanation",
    "tags": ["lowercase", "matching", "keywords"],
    "dos": ["required practice 1"],
    "donts": ["prohibited practice 1"],
    "forbiddenTerms": ["short anti-pattern keyword or phrase to flag"]
  }
]

DOCUMENT:
${rawText.slice(0, 28000)}`;

  const parsed = await callGeminiJson(prompt);
  if (!Array.isArray(parsed) || parsed.length === 0) return null;
  return parsed;
}

export async function aiAuditIssue(issue, activeDecisions) {
  if (!isAiEnabled() || !activeDecisions || activeDecisions.length === 0) return null;

  const compactDecisions = activeDecisions.map((d) => ({
    id: d.id,
    title: d.title,
    category: d.category,
    summary: d.summary,
    dos: d.dos,
    donts: d.donts
  }));

  const prompt = `You are DecisionGuard, an automated Staff Software Architect & Business Analyst auditing a Jira ticket (in any language, including English or Turkish) against the team's Active decisions.

JIRA TICKET:
Key: ${issue.key}
Summary: ${issue.summary}
Description: ${issue.description || '(none)'}
Labels: ${(issue.labels || []).join(', ')}

ACTIVE DECISIONS:
${JSON.stringify(compactDecisions)}

Analyze semantically (NOT just exact keyword matching — catch paraphrased or indirect violations too, e.g. "store session in browser storage" or "tarayıcı hafızasında tut" violates HttpOnly cookie auth rules).

Return strictly a JSON object with this schema:
{
  "relevantDecisionIds": ["IDs of Active decisions that govern this ticket"],
  "conflicts": [
    {
      "decisionId": "violated decision ID",
      "reason": "clear 1-sentence explanation of why this ticket violates the decision",
      "requiredFix": "concrete 1-sentence fix required before coding"
    }
  ]
}`;

  const result = await callGeminiJson(prompt);
  if (!result || typeof result !== 'object') return null;
  return {
    relevantDecisionIds: Array.isArray(result.relevantDecisionIds)
      ? result.relevantDecisionIds
      : [],
    conflicts: Array.isArray(result.conflicts) ? result.conflicts : []
  };
}
