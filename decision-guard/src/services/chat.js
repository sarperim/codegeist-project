import {
  getDecisions,
  getDashboardMetrics,
  updateDecision,
  createDecision,
  fetchJiraIssue,
  getLinkedDecisionIds,
  analyzeIssueContext,
  publishAllDecisionsToConfluence,
  syncAllBoardTickets
} from './decisions';
import { isAiEnabled } from './ai';
import api from '@forge/api';

async function callGeminiChat(message, history, decisions, issueOverview) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;

  const systemContext = `You are DecisionGuard Architect, an AI Staff Architect & Business Analyst embedded inside Jira.
Respond concisely in the same language the user writes in (Turkish or English).

CURRENT DECISIONS:
${JSON.stringify(
  decisions.map((d) => ({
    id: d.id,
    title: d.title,
    category: d.category,
    status: d.status,
    summary: d.summary,
    dos: d.dos,
    donts: d.donts
  }))
)}

RECENT JIRA TICKETS:
${JSON.stringify(
  (issueOverview || []).slice(0, 12).map((i) => ({
    key: i.key,
    summary: i.summary,
    linkedIds: i.linkedIds,
    conflicts: i.conflicts
  }))
)}

If the user asks to MODIFY an existing decision, include a JSON action block inside your JSON response.
Return strictly valid JSON:
{
  "reply": "your helpful concise response",
  "action": null | {
    "type": "update_decision" | "create_decision",
    "decisionId": "SEC-001 (for update_decision)",
    "title": "...",
    "category": "Architecture|Security|Business Rule|API Contract",
    "summary": "...",
    "dos": ["..."],
    "donts": ["..."],
    "tags": ["..."],
    "forbiddenTerms": ["..."]
  }
}`;

  const contents = [
    { role: 'user', parts: [{ text: systemContext }] },
    ...(history || []).slice(-6).map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.text }]
    })),
    { role: 'user', parts: [{ text: message }] }
  ];

  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await api.fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents,
        generationConfig: {
          temperature: 0.2,
          responseMimeType: 'application/json'
        }
      })
    });
    if (!res.ok) return null;
    const data = await res.json();
    const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!raw) return null;
    return JSON.parse(raw);
  } catch (err) {
    console.error('[Chat] Gemini error:', err);
    return null;
  }
}

export async function handleArchitectChat({ message, history = [], selectedDecisionId = null }) {
  const text = (message || '').trim();
  if (!text) {
    return { reply: 'Please enter a message.', actionsTaken: [] };
  }

  const [decisions, dashboard] = await Promise.all([
    getDecisions(),
    getDashboardMetrics()
  ]);
  const issueOverview = dashboard?.issueOverview || [];
  const actionsTaken = [];

  // 1. Try Gemini AI if GEMINI_API_KEY is configured
  if (isAiEnabled()) {
    const aiResp = await callGeminiChat(text, history, decisions, issueOverview);
    if (aiResp && aiResp.reply) {
      if (aiResp.action?.type === 'update_decision' && aiResp.action.decisionId) {
        const res = await updateDecision(aiResp.action.decisionId, aiResp.action);
        if (!res.error) {
          actionsTaken.push(`Updated ${res.updated.id} to v${res.updated.version}`);
        }
      } else if (aiResp.action?.type === 'create_decision' && aiResp.action.title) {
        const created = await createDecision(aiResp.action);
        actionsTaken.push(`Created ${created.id}: ${created.title}`);
      }
      return {
        reply: aiResp.reply,
        actionsTaken,
        decisions: actionsTaken.length > 0 ? await getDecisions() : undefined
      };
    }
  }

  // 2. Smart built-in Architect Assistant (works even without external API key!)
  const lower = text.toLowerCase();

  // Intent A: Inspect specific Jira ticket (e.g. KAN-2, KAN-5)
  const ticketMatch = text.match(/\b([A-Z]{2,10}-\d+)\b/);
  if (ticketMatch) {
    const key = ticketMatch[1];
    const issue = await fetchJiraIssue(key);
    const linkedIds = await getLinkedDecisionIds(key);
    const analysis = analyzeIssueContext(issue, decisions, linkedIds);
    const lines = [
      `**${key}:** ${issue.summary || '(no summary)'}`,
      `• Linked Active Decisions: ${
        analysis.linkedDecisions.length > 0
          ? analysis.linkedDecisions.map((d) => `${d.id} (${d.title})`).join(', ')
          : 'None'
      }`
    ];
    if (analysis.conflicts.length > 0) {
      lines.push(`• **Conflicts Detected (${analysis.conflicts.length}):**`);
      for (const c of analysis.conflicts) {
        lines.push(`  - ${c.decisionId}: ${c.reason} → Fix: ${c.requiredFix}`);
      }
    } else {
      lines.push('• Status: **Compliant** (0 UNSAT conflicts detected).');
    }
    const tel = analysis.mcpContextPack?.optimizationTelemetry;
    if (tel) {
      lines.push(
        `• MCP Context Pack: ${tel.compiledTokens} tokens (${tel.tokenSavingsPct}% compressed via BM25 + 0/1 Knapsack).`
      );
    }
    return { reply: lines.join('\n'), actionsTaken };
  }

  // Intent B: Update / append rule to a specific decision (e.g. "SEC-001 güncelle: ..." or "Update SEC-001: ...")
  const decMatch = text.match(/\b((?:SEC|ADR|BR|API|DEC)-\d{1,4})\b/i);
  const targetDecId = decMatch ? decMatch[1].toUpperCase() : selectedDecisionId;
  const isModifyIntent = /(update|edit|modify|change|add rule|güncelle|değiştir|ekle|düzenle)/i.test(
    lower
  );

  if (targetDecId && isModifyIntent) {
    const dec = decisions.find((d) => d.id === targetDecId);
    if (dec) {
      const colonIdx = text.indexOf(':');
      if (colonIdx !== -1 && text.slice(colonIdx + 1).trim().length > 4) {
        const newClause = text.slice(colonIdx + 1).trim();
        const isNegative = /(never|don't|do not|yasak|kullanma|avoid)/i.test(newClause);
        const patch = isNegative
          ? { donts: [...(dec.donts || []), newClause] }
          : { dos: [...(dec.dos || []), newClause] };
        const res = await updateDecision(dec.id, patch);
        if (!res.error) {
          actionsTaken.push(`Updated ${dec.id} → v${res.updated.version} & queued Confluence/Jira sync`);
          return {
            reply: `**${dec.id}** güncellendi (**v${res.updated.version}**):\n• Yeni kural (${isNegative ? "DON'T" : 'DO'}): ${newClause}\n• Confluence sayfası ve ilgili Jira ticket'ları arka planda otomatik senkronlanıyor.`,
            actionsTaken,
            decisions: res.decisions
          };
        }
      }
      return {
        reply: `**${dec.id}: ${dec.title}** (v${dec.version || 1})\n• Özet: ${dec.summary}\n• DO: ${(dec.dos || []).join('; ') || '-'}\n• DON'T: ${(dec.donts || []).join('; ') || '-'}\n\nDeğiştirmek için şöyle yazabilirsin:\n\`${dec.id} güncelle: Refresh token süresi en fazla 7 gün olmalı\``,
        actionsTaken
      };
    }
  }

  // Intent C: Sync Confluence & Jira
  if (/(sync|senkron|confluence)/i.test(lower)) {
    const pub = await publishAllDecisionsToConfluence();
    const sync = await syncAllBoardTickets(pub.decisions);
    actionsTaken.push(`Published ${pub.publishedCount} Confluence pages & synced ${sync.scanned} Jira tickets`);
    return {
      reply: `Senkronizasyon tamamlandı:\n• **${pub.publishedCount}** karar Confluence'ta yayınlandı ve etiketlendi.\n• **${sync.scanned}** Jira ticket'ı tarandı (**${sync.conflictsFound}** çelişki işaretlendi).`,
      actionsTaken,
      decisions: pub.decisions
    };
  }

  // Intent D: Audit / Conflicts / Summary
  if (/(conflict|çelişki|audit|tara|hata|sorun)/i.test(lower)) {
    const conflicting = issueOverview.filter((i) => i.conflictCount > 0);
    if (conflicting.length === 0) {
      return {
        reply: `Şu an taranan **${issueOverview.length}** Jira ticket'ında **0 çelişki** var (Compliance Score: **${dashboard.complianceScore}%**).`,
        actionsTaken
      };
    }
    const lines = [
      `Taranan **${issueOverview.length}** ticket'ta **${conflicting.length}** çelişkili kart bulundu (Compliance Score: **${dashboard.complianceScore}%**):`
    ];
    for (const c of conflicting) {
      lines.push(`• **${c.key}** (${c.conflicts.join(', ')}): ${c.summary}`);
    }
    lines.push('\nHerhangi bir kartın detayını görmek için sadece numarasını yaz (ör. `KAN-5`).');
    return { reply: lines.join('\n'), actionsTaken };
  }

  // Default: Summarize active guardrails + show what user can ask
  const active = decisions.filter((d) => d.status === 'Active');
  const lines = [
    `Şu an **${active.length} aktif karar** ve **${issueOverview.length} Jira ticket'ı** takip ediliyor (Compliance: **${dashboard?.complianceScore ?? 100}%**):`
  ];
  for (const d of active.slice(0, 6)) {
    lines.push(`• **${d.id}** [${d.category}]: ${d.title}`);
  }
  lines.push(
    '\nŞunları doğrudan sohbetten yapabilirsin:\n• `KAN-2` → Ticket analizi & UNSAT çelişki kontrolü\n• `Çelişkileri tara` → Tüm panodaki hatalı kartları listele\n• `SEC-001 güncelle: Refresh token 7 gün olmalı` → Kararı güncelle & Confluence/Jira senkronla\n• `Confluence senkronla` → Tüm kararları Confluence ve Jira ile eşitle'
  );
  return { reply: lines.join('\n'), actionsTaken };
}
