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
import { solveFormalConstraints } from '../engine/graph-solver';
import { isAiEnabled } from './ai';
import api from '@forge/api';

function isTurkishText(text) {
  const s = (text || '').toLowerCase();
  if (/[çğıöşü]/.test(s)) return true;
  return /\b(merhaba|selam|nasil|nedir|neler|tara|celiski|guncelle|ekle|eklemek|eklmek|istiyorum|degistir|senkron|karar|kart|kural|bak|soyle|yardim|olmali|olsun|yap|yapmak|kullan|kullanmak|var mi|hangi|neden|bunu|sunu|tamam|evet|hayir)\b/.test(
    s
  );
}

async function callGeminiChat(message, history, decisions, issueOverview) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;

  const systemContext = `You are DecisionGuard Architect — a friendly, sharp Senior Staff Architect working right alongside the user inside Jira.
Personality & Style:
- Talk like a real, helpful human teammate — warm, natural, conversational, and direct. Never sound like a robotic CLI or dump rigid templates.
- Match the user's exact language 100% (if they write in Turkish, reply purely in natural Turkish; if English, purely in natural English — never mix languages).
- Keep answers concise, clear, and actionable. Explain *why* a rule matters in plain language.

CURRENT DECISIONS IN HUB:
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

If the user asks to modify or create a decision, include an "action" object so the system applies it automatically.
Return strictly valid JSON:
{
  "reply": "your natural human-like response in the user's language",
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
    ...(history || []).slice(-8).map((m) => ({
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
          temperature: 0.45,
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
  const tr = isTurkishText(text);

  if (!text) {
    return {
      reply: tr ? 'Nasıl yardımcı olabilirim?' : 'How can I help you today?',
      actionsTaken: []
    };
  }

  const [decisions, dashboard] = await Promise.all([
    getDecisions(),
    getDashboardMetrics()
  ]);
  const issueOverview = dashboard?.issueOverview || [];
  const actionsTaken = [];

  // 1. Live LLM conversation when GEMINI_API_KEY is configured
  if (isAiEnabled()) {
    const aiResp = await callGeminiChat(text, history, decisions, issueOverview);
    if (aiResp && aiResp.reply) {
      if (aiResp.action?.type === 'update_decision' && aiResp.action.decisionId) {
        const res = await updateDecision(aiResp.action.decisionId, aiResp.action);
        if (!res.error) {
          actionsTaken.push(`Updated ${res.updated.id} → v${res.updated.version}`);
        }
      } else if (aiResp.action?.type === 'create_decision' && aiResp.action.title) {
        const created = await createDecision(aiResp.action);
        actionsTaken.push(`Created ${created.id}`);
      }
      return {
        reply: aiResp.reply,
        actionsTaken,
        decisions: actionsTaken.length > 0 ? await getDecisions() : undefined
      };
    }
  }

  // 2. Natural, language-matched fallback (100% Turkish OR 100% English — never mixed!)
  const lower = text.toLowerCase();

  // Greeting
  if (/^(merhaba|selam|slm|hey|hi|hello)\b/i.test(lower)) {
    const activeCount = decisions.filter((d) => d.status === 'Active').length;
    return {
      reply: tr
        ? `Selam! Şu an projede ${activeCount} aktif mimari/iş kararını ve ${issueOverview.length} Jira kartını takip ediyorum. İstersen bir ticket numarası yaz (örneğin KAN-2) beraber inceleyelim, istersen çelişkileri tarayalım ya da bir kararı birlikte güncelleyelim.`
        : `Hey! I'm tracking ${activeCount} active decisions and ${issueOverview.length} Jira tickets right now. Drop a ticket key (like KAN-2) to inspect it, ask me to scan for conflicts, or tell me which decision you'd like to update.`,
      actionsTaken
    };
  }

  // Ticket inspection
  const ticketMatch = text.match(/\b([A-Z]{2,10}-\d+)\b/);
  if (ticketMatch) {
    const key = ticketMatch[1];
    const issue = await fetchJiraIssue(key);
    const linkedIds = await getLinkedDecisionIds(key);
    const analysis = analyzeIssueContext(issue, decisions, linkedIds);
    const linkedNames = analysis.linkedDecisions.map((d) => `${d.id} (${d.title})`).join(', ');

    if (tr) {
      if (analysis.conflicts.length > 0) {
        const confLines = analysis.conflicts
          .map((c) => `• ${c.decisionId} ile çelişiyor: ${c.requiredFix}`)
          .join('\n');
        return {
          reply: `${key} kartına baktım ("${issue.summary || 'başlıksız'}"). Burada kod yazmadan önce düzeltmemiz gereken ${analysis.conflicts.length} önemli çelişki var:\n\n${confLines}\n\nİstersen ilgili kararı birlikte güncelleyebiliriz ya da bu kartı bu kurallara göre düzenleyebilirsin.`,
          actionsTaken
        };
      }
      return {
        reply: `${key} kartı ("${issue.summary || 'başlıksız'}") şu an temiz görünüyor, herhangi bir kural çelişkisi yok.${
          linkedNames ? ` Bu kartı ilgilendiren aktif kurallar: ${linkedNames}.` : ''
        }`,
        actionsTaken
      };
    }

    if (analysis.conflicts.length > 0) {
      const confLines = analysis.conflicts
        .map((c) => `• Conflicts with ${c.decisionId}: ${c.requiredFix}`)
        .join('\n');
      return {
        reply: `I checked ${key} ("${issue.summary || 'untitled'}") and spotted ${analysis.conflicts.length} conflict(s) to resolve before coding:\n\n${confLines}`,
        actionsTaken
      };
    }
    return {
      reply: `${key} ("${issue.summary || 'untitled'}") looks clean — no conflicts detected.${
        linkedNames ? ` Governing rules: ${linkedNames}.` : ''
      }`,
      actionsTaken
    };
  }

  // Formal UNSAT Check FIRST (unless user is explicitly editing with "ID güncelle: ...")
  const explicitEditCmd = text.match(/\b((?:SEC|ADR|BR|API|DEC)-\d{1,4})\b.*:/i);
  if (!explicitEditCmd) {
    const formalCheck = solveFormalConstraints(text, decisions);
    if (!formalCheck.satisfiable && formalCheck.unsatProofs.length > 0) {
      const p = formalCheck.unsatProofs[0];
      return {
        reply: tr
          ? `Hayır, eklememelisin — bu istediğin **${p.decisionId}** (${p.decisionTitle}) kararıyla doğrudan çelişiyor!\n\n• Formal İspat: ${p.proof}\n• Bunun yerine yapmamız gereken: ${p.requiredFix}\n\nEğer bu kuralı gerçekten değiştirmek istiyorsan "${p.decisionId} güncelle: ..." yazabilir veya karar panelinden Supersede ile yeni karara geçebilirsin.`
          : `No — that directly contradicts **${p.decisionId}** (${p.decisionTitle})!\n\n• Formal Proof: ${p.proof}\n• Required approach: ${p.requiredFix}\n\nIf you intentionally want to change this rule, write "Update ${p.decisionId}: ..." or use Supersede.`,
        actionsTaken: [`Formal UNSAT Check: Blocked by ${p.decisionId}`]
      };
    }
  }

  // Update decision (only when explicit decision ID is mentioned OR explicit edit verb without question)
  const decMatch = text.match(/\b((?:SEC|ADR|BR|API|DEC)-\d{1,4})\b/i);
  const targetDecId = decMatch ? decMatch[1].toUpperCase() : null;
  const isModifyIntent = /(update|edit|modify|change|güncelle|guncelle|değiştir|degistir|düzenle|duzenle)/i.test(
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
          actionsTaken.push(`Updated ${dec.id} → v${res.updated.version}`);
          return {
            reply: tr
              ? `Tamamdır, ${dec.id} kararını v${res.updated.version} olarak güncelledim ve "${newClause}" kuralını ekledim. Confluence sayfası ve ilgili Jira kartları da arka planda güncelleniyor.`
              : `Done — I updated ${dec.id} to v${res.updated.version} with "${newClause}". Confluence and affected Jira tickets are syncing automatically.`,
            actionsTaken,
            decisions: res.decisions
          };
        }
      }
      return {
        reply: tr
          ? `${dec.id} ("${dec.title}") şu an v${dec.version || 1} sürümünde. Özeti: ${dec.summary}\n\nYeni bir kural eklemek istersen bana şöyle yazman yeterli: "${dec.id} güncelle: Refresh token süresi 7 gün olmalı"`
          : `${dec.id} ("${dec.title}") is currently at v${dec.version || 1}: ${dec.summary}\n\nTo add a rule, just tell me like: "Update ${dec.id}: Refresh tokens must expire in 7 days"`,
        actionsTaken
      };
    }
  }

  // Sync Confluence & Jira
  if (/(sync|senkron|confluence)/i.test(lower)) {
    const pub = await publishAllDecisionsToConfluence();
    const sync = await syncAllBoardTickets(pub.decisions);
    actionsTaken.push(`Synced ${pub.publishedCount} Confluence pages & ${sync.scanned} Jira tickets`);
    return {
      reply: tr
        ? `Her şeyi eşitledim! ${pub.publishedCount} karar sayfası Confluence'ta güncellenip etiketlendi, ${sync.scanned} Jira kartı tarandı ve ${sync.conflictsFound} çelişki işaretlendi.`
        : `All synced! Published ${pub.publishedCount} labeled pages to Confluence and scanned ${sync.scanned} Jira tickets (${sync.conflictsFound} conflicts flagged).`,
      actionsTaken,
      decisions: pub.decisions
    };
  }

  // Conflict scan
  if (/(conflict|çelişki|audit|tara|hata|sorun)/i.test(lower)) {
    const conflicting = issueOverview.filter((i) => i.conflictCount > 0);
    if (conflicting.length === 0) {
      return {
        reply: tr
          ? `Panodaki ${issueOverview.length} Jira kartını taradım, şu an hiç çelişki görünmüyor — uyumluluk skorumuz %${dashboard.complianceScore}!`
          : `I scanned all ${issueOverview.length} Jira tickets and everything is clean — ${dashboard.complianceScore}% compliance!`,
        actionsTaken
      };
    }
    const list = conflicting
      .map((c) => `• ${c.key} (${c.conflicts.join(', ')}): ${c.summary}`)
      .join('\n');
    return {
      reply: tr
        ? `Panodaki ${issueOverview.length} kart arasında dikkat etmemiz gereken ${conflicting.length} çelişkili kart yakaladım (uyumluluk: %${dashboard.complianceScore}):\n\n${list}\n\nHangisinin detayına bakmak istersen sadece kart kodunu yazman yeterli.`
        : `I found ${conflicting.length} conflicting ticket(s) out of ${issueOverview.length} (${dashboard.complianceScore}% compliance):\n\n${list}\n\nJust reply with any ticket key to inspect it closely.`,
      actionsTaken
    };
  }

  // General helpful fallback
  const active = decisions.filter((d) => d.status === 'Active');
  return {
    reply: tr
      ? `Şu an ${active.length} aktif karar ve ${issueOverview.length} Jira kartını takip ediyorum. İstersen "çelişkileri tara" diyebilir, bir kart numarası (ör. KAN-2) yazabilir ya da "SEC-001 güncelle: ..." şeklinde doğrudan kural ekleyebilirsin.\n\n(Not: Tam serbest yapay zeka sohbeti için terminalden GEMINI_API_KEY tanımlarsan tüm sorularına doğal LLM ile cevap verebilirim.)`
      : `I'm currently tracking ${active.length} active decisions and ${issueOverview.length} Jira tickets. You can ask me to "scan conflicts", drop a ticket key like KAN-2, or say "Update SEC-001: ..." to modify a rule.\n\n(Tip: Set GEMINI_API_KEY via Forge variables to unlock full free-form LLM conversation.)`,
    actionsTaken
  };
}
