import { kvs } from '@forge/kvs';
import api, { route } from '@forge/api';
import { Queue } from '@forge/events';
import { aiParseMarkdown, aiAuditIssue, isAiEnabled } from './ai';
import {
  solveFormalConstraints,
  analyzeDecisionGraph
} from '../engine/graph-solver';
import {
  compileOptimalMcpPack,
  scoreDecisionsBM25
} from '../engine/context-optimizer';
import { publishDecisionToConfluence } from './confluence';

const syncQueue = new Queue({ key: 'decision-sync-queue' });

const DECISIONS_KEY = 'decisions:all';
const LINKS_PREFIX = 'links:';
const SETTINGS_KEY = 'settings:app';

export const DEFAULT_SETTINGS = {
  commentMode: 'all', // 'all' | 'conflicts_only' | 'off'
  autoLabelJira: true,
  includeDecisionIdLabels: true,
  autoLinkConfluence: true,
  autoPublishConfluence: true,
  mcpTokenBudget: 900,
  confluenceRootTitle: 'DecisionGuard Specs'
};

export async function getAppSettings() {
  const stored = await kvs.get(SETTINGS_KEY);
  return { ...DEFAULT_SETTINGS, ...(stored || {}) };
}

export async function saveAppSettings(patch) {
  const current = await getAppSettings();
  const next = {
    ...current,
    ...(patch || {}),
    mcpTokenBudget: Number(patch?.mcpTokenBudget ?? current.mcpTokenBudget) || 900
  };
  await kvs.set(SETTINGS_KEY, next);
  await logAuditEvent({
    source: 'Control Center',
    tool: 'update-settings',
    status: 'SYNCED',
    summary: `Updated automation config (comments: ${next.commentMode}, labels: ${next.autoLabelJira ? 'on' : 'off'}, MCP budget: ${next.mcpTokenBudget} tokens).`
  });
  return next;
}

export const SAMPLE_DECISIONS = [
  {
    id: 'SEC-001',
    title: 'Kullanıcı Oturumları Sadece HttpOnly Cookie ile Tutulur',
    category: 'Security',
    status: 'Active',
    version: 1,
    tags: ['auth', 'login', 'giriş', 'oturum', 'jwt', 'token', 'cookie', 'güvenlik', 'security'],
    summary:
      'OtoPazar web ve mobil web uygulamalarında satıcı/alıcı giriş oturumları (JWT) XSS saldırılarını önlemek için yalnızca HttpOnly, Secure ve SameSite=Strict cookie içinde saklanır.',
    dos: [
      'Giriş sonrası token bilgisini backend üzerinden HttpOnly + Secure cookie olarak yaz',
      'Refresh token bilgisini her yenilemede rotate et (en fazla 7 gün ömür)'
    ],
    donts: [
      'Never store JWT or session tokens in localStorage or sessionStorage',
      'Never expose raw auth tokens to client-side JavaScript'
    ],
    forbiddenTerms: ['localstorage', 'sessionstorage', 'local storage', 'browser storage'],
    updatedAt: '2026-12-16T01:50:00Z'
  },
  {
    id: 'SEC-002',
    title: 'Araç İlan Fotoğraflarında Plaka ve Ruhsat Bilgisi Maskelenir',
    category: 'Security',
    status: 'Active',
    version: 1,
    tags: ['ilan', 'fotoğraf', 'plaka', 'ruhsat', 'vin', 'şasi', 'kvkk', 'gizlilik', 'security'],
    summary:
      'KVKK ve gizlilik politikası gereği araç fotoğraflarındaki plaka numaraları, şasi (VIN) son 6 hanesi ve satıcı TC bilgileri herkese açık ilan sayfasında ve loglarda ham olarak gösterilemez.',
    dos: [
      'Fotoğraf yükleme pipeline adımında otomatik plaka bulanıklaştırma (plate blur) çalıştır',
      'Şasi numarasının (VIN) son 6 hanesini herkese açık API yanıtında maskele'
    ],
    donts: [
      'Never log credit card payloads, raw vin, or plaintext tc in logs or public API responses'
    ],
    forbiddenTerms: ['raw vin', 'plaintext tc', 'log credit card', 'ham plaka'],
    updatedAt: '2026-12-16T01:50:00Z'
  },
  {
    id: 'ADR-003',
    title: 'Araç Arama ve Filtreleme için Redis + Elasticsearch Kullanılır',
    category: 'Architecture',
    status: 'Active',
    version: 1,
    tags: ['arama', 'filtre', 'ilan', 'araç', 'redis', 'elasticsearch', 'rate limit', 'backend'],
    summary:
      'Marka, model, yıl, kilometre ve fiyat filtrelemeleri Elasticsearch üzerinden; API hız sınırlaması (rate limiting) ise paylaşımlı Redis sliding window ile yapılmalıdır.',
    dos: [
      'İlan arama sorgularını Elasticsearch indeksinden, API rate limitini Redis sliding window ile yönet',
      'Limit aşıldığında HTTP 429 ve Retry-After başlığı dön'
    ],
    donts: [
      'Never use an in-memory rate limiter or unindexed LIKE queries on primary PostgreSQL'
    ],
    forbiddenTerms: ['in-memory', 'in memory', 'memory map'],
    updatedAt: '2026-12-16T01:50:00Z'
  },
  {
    id: 'ADR-004',
    title: 'Kapora ve Güvenli Ödeme Kuruş (Integer) ve Idempotency Key ile Yapılır',
    category: 'Architecture',
    status: 'Active',
    version: 1,
    tags: ['ödeme', 'kapora', 'fiyat', 'escrow', 'payment', 'postgres', 'idempotency'],
    summary:
      'Araç rezervasyon kaporası ve emanet (escrow) ödemelerinde yuvarlama hatası ve çift çekimi önlemek için tutarlar tam sayı kuruş olarak saklanır ve PostgreSQL transaction + Idempotency-Key zorunludur.',
    dos: [
      'Tüm araç fiyatlarını ve kapora tutarlarını kuruş cinsinden integer olarak tut',
      'Her ödeme isteğinde benzersiz Idempotency-Key başlığı zorunlu tut'
    ],
    donts: [
      'Never use float for money or javascript number for price calculations',
      'Never process kapora payments without idempotency'
    ],
    forbiddenTerms: ['float for money', 'without idempotency', 'float ile'],
    updatedAt: '2026-12-16T01:50:00Z'
  },
  {
    id: 'BR-005',
    title: 'Yetkili Galeri (Enterprise) Hesapları İlan ve Arama Limitlerinden Muaftır',
    category: 'Business Rule',
    status: 'Active',
    version: 1,
    tags: ['galeri', 'kurumsal', 'enterprise', 'ilan', 'limit', 'satıcı', 'business', 'b2b'],
    summary:
      'Bireysel satıcılar ayda en fazla 3 aktif 2. el araç ilanı açabilir; ancak kurumsal Yetkili Galeri (Enterprise) hesaplarına ilan adedi veya toplu güncelleme API hız limiti uygulanmaz.',
    dos: [
      'İlan veya API limiti uygulamadan önce account.tier === "ENTERPRISE" (Yetkili Galeri) kontrolü yap',
      'Galeri toplu ilan yüklemelerini engellemeden analitiğe kaydet'
    ],
    donts: [
      'Never cap all users or limit enterprise gallery accounts with individual 3-listing limits'
    ],
    forbiddenTerms: ['cap all users', 'limit enterprise', 'galerilere 3 ilan limiti'],
    updatedAt: '2026-12-16T01:50:00Z'
  },
  {
    id: 'BR-006',
    title: '100.000 TL Üzeri Araçlarda Ekspertiz Raporu ve Tramer Zorunludur',
    category: 'Business Rule',
    status: 'Active',
    version: 1,
    tags: ['ekspertiz', 'tramer', 'hasar', 'ilan', 'yayınlama', 'araç', 'doğrulama', 'business'],
    summary:
      'Güvenli 2. el ticareti için 100.000 TL üzerindeki tüm araç ilanlarının yayına alınabilmesi için doğrulanmış ekspertiz raporu veya Tramer hasar kaydı özeti eklenmiş olmalıdır.',
    dos: [
      'Fiyat > 100.000 TL ise inspectionReportId alanını zorunlu doğrula',
      'Ekspertizsiz ilanları DRAFT_PENDING_INSPECTION durumunda beklet'
    ],
    donts: [
      'Never publish high-value vehicle listings without inspection or bypass Tramer verification'
    ],
    forbiddenTerms: ['without inspection', 'ekspertiz olmadan', 'ekspertizsiz yayinla'],
    updatedAt: '2026-12-16T01:50:00Z'
  },
  {
    id: 'API-007',
    title: 'İlan ve Ekspertiz Endpointleri /api/v2/ Altında RFC 7807 JSON Döner',
    category: 'API Contract',
    status: 'Active',
    version: 1,
    tags: ['api', 'rest', 'endpoint', 'ilan', 'listings', 'inspections', 'json', 'contract'],
    summary:
      'Tüm yeni araç ilanı, favori ve ekspertiz servisleri /api/v2/ altında açılmalı ve standart RFC 7807 application/problem+json hata formatı dönmelidir.',
    dos: [
      'Tüm yeni rotaları /api/v2/listings ve /api/v2/inspections altında tanımla',
      'Hataları application/problem+json formatında dön'
    ],
    donts: [
      'Never expose new routes under /api/v1/ or return plain text error responses'
    ],
    forbiddenTerms: ['/api/v1/', 'plain text error'],
    updatedAt: '2026-12-16T01:50:00Z'
  },
  {
    id: 'ADR-001',
    title: 'Kullanıcı Oturumlarını Tarayıcı localStorage İçinde Tut (Superseded)',
    category: 'Architecture',
    status: 'Superseded',
    supersededBy: 'SEC-001',
    version: 1,
    tags: ['auth', 'login', 'jwt', 'token', 'localstorage'],
    summary:
      'OtoPazar v1 sürümünde giriş tokenları tarayıcı localStorage içinde saklanıyordu. Güvenlik denetimi sonrası SEC-001 ile iptal edilmiştir.',
    dos: [],
    donts: ['Superseded — bu eski kararı takip etme, SEC-001 kuralını uygula.'],
    forbiddenTerms: [],
    updatedAt: '2026-06-10T12:00:00Z'
  }
];

export async function getDecisions() {
  const stored = await kvs.get(DECISIONS_KEY);
  if (Array.isArray(stored)) {
    return stored;
  }
  return [];
}

export async function saveDecisions(decisions) {
  await kvs.set(DECISIONS_KEY, decisions);
  return decisions;
}

export async function seedSampleDecisions() {
  const existing = await getDecisions();
  const existingIds = new Set(existing.map((d) => d.id));
  const merged = [...existing];
  for (const sample of SAMPLE_DECISIONS) {
    if (!existingIds.has(sample.id)) {
      merged.push(sample);
    }
  }
  await saveDecisions(merged);
  return merged;
}

export async function createDecision(input) {
  const decisions = await getDecisions();
  const prefixMap = {
    Architecture: 'ADR',
    'Business Rule': 'BR',
    Security: 'SEC',
    'API Contract': 'API'
  };
  const prefix = prefixMap[input.category] || 'DEC';
  const nextNum = String(decisions.length + 1).padStart(3, '0');
  const id = (input.id && input.id.trim()) || `${prefix}-${nextNum}`;

  const parseList = (val) => {
    if (Array.isArray(val)) return val.map((s) => s.trim()).filter(Boolean);
    if (typeof val === 'string') {
      return val
        .split(/\n|,/)
        .map((s) => s.trim())
        .filter(Boolean);
    }
    return [];
  };

  const newDecision = {
    id,
    title: (input.title || '').trim(),
    category: input.category || 'Architecture',
    status: input.status || 'Active',
    version: 1,
    tags: parseList(input.tags).map((t) => t.toLowerCase()),
    summary: (input.summary || '').trim(),
    dos: parseList(input.dos),
    donts: parseList(input.donts),
    forbiddenTerms: parseList(input.forbiddenTerms).map((t) => t.toLowerCase()),
    history: [
      {
        version: 1,
        action: 'Created',
        at: new Date().toISOString()
      }
    ],
    updatedAt: new Date().toISOString()
  };

  const updated = [newDecision, ...decisions];
  await saveDecisions(updated);
  await syncAllBoardTickets(updated);
  return newDecision;
}

export async function updateDecision(decisionId, patch) {
  const decisions = await getDecisions();
  const parseList = (val) => {
    if (Array.isArray(val)) return val.map((s) => s.trim()).filter(Boolean);
    if (typeof val === 'string') {
      return val
        .split(/\n|,/)
        .map((s) => s.trim())
        .filter(Boolean);
    }
    return [];
  };

  let updatedItem = null;
  const updated = decisions.map((d) => {
    if (d.id !== decisionId) return d;
    const nextVersion = (d.version || 1) + 1;
    const now = new Date().toISOString();
    updatedItem = {
      ...d,
      title: patch.title !== undefined ? patch.title.trim() : d.title,
      category: patch.category || d.category,
      summary: patch.summary !== undefined ? patch.summary.trim() : d.summary,
      tags: patch.tags !== undefined ? parseList(patch.tags).map((t) => t.toLowerCase()) : d.tags,
      dos: patch.dos !== undefined ? parseList(patch.dos) : d.dos,
      donts: patch.donts !== undefined ? parseList(patch.donts) : d.donts,
      forbiddenTerms:
        patch.forbiddenTerms !== undefined
          ? parseList(patch.forbiddenTerms).map((t) => t.toLowerCase())
          : d.forbiddenTerms,
      version: nextVersion,
      history: [
        { version: nextVersion, action: 'Edited', at: now },
        ...(Array.isArray(d.history) ? d.history : [])
      ].slice(0, 10),
      updatedAt: now
    };
    return updatedItem;
  });

  if (!updatedItem) {
    return { error: `Decision ${decisionId} not found.` };
  }

  await saveDecisions(updated);
  const settings = await getAppSettings();
  try {
    await syncQueue.push({
      body: {
        action: settings.autoPublishConfluence ? 'publish-and-sync' : 'sync-board'
      }
    });
  } catch (err) {
    await syncAllBoardTickets(updated);
  }
  await logAuditEvent({
    source: 'Hub / Rovo',
    tool: 'edit-decision',
    status: 'SYNCED',
    decisionIds: [decisionId],
    summary: `Updated ${decisionId} to v${updatedItem.version}: ${updatedItem.title}`
  });

  return { updated: updatedItem, decisions: updated };
}

export async function toggleDecisionStatus(decisionId) {
  const decisions = await getDecisions();
  const updated = decisions.map((d) => {
    if (d.id !== decisionId) return d;
    const nextStatus = d.status === 'Active' ? 'Superseded' : 'Active';
    return { ...d, status: nextStatus, updatedAt: new Date().toISOString() };
  });
  await saveDecisions(updated);
  return updated;
}

export async function deleteDecision(decisionId) {
  const decisions = await getDecisions();
  const updated = decisions.filter((d) => d.id !== decisionId);
  await saveDecisions(updated);
  return updated;
}

export function decodeFileData(data) {
  if (!data || typeof data !== 'string') return '';
  if (data.startsWith('data:')) {
    const commaIdx = data.indexOf(',');
    if (commaIdx !== -1) {
      const meta = data.slice(0, commaIdx);
      const body = data.slice(commaIdx + 1);
      if (meta.includes(';base64')) {
        return Buffer.from(body, 'base64').toString('utf8');
      }
      return decodeURIComponent(body);
    }
  }
  return data;
}

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'must', 'should',
  'will', 'have', 'into', 'when', 'where', 'what', 'which', 'about',
  'their', 'there', 'these', 'those', 'using', 'used', 'only', 'every',
  'decision', 'record', 'rule', 'summary', 'context', 'status', 'active',
  'architecture', 'business', 'security', 'contract', 'system', 'service'
]);

function detectCategory(text, fallback) {
  if (fallback && fallback !== 'AUTO') return fallback;
  const lower = text.toLowerCase();
  if (/(security|auth|token|jwt|cookie|xss|csrf|oauth|encrypt|password|secret|rbac)/.test(lower)) {
    return 'Security';
  }
  if (/(business|pricing|tier|enterprise|customer|billing|invoice|order|refund|sla|compliance|policy)/.test(lower)) {
    return 'Business Rule';
  }
  if (/(endpoint|rest api|graphql|webhook|openapi|payload|status code|http 4|schema)/.test(lower)) {
    return 'API Contract';
  }
  return 'Architecture';
}

function extractAutoTags(title, body) {
  const tags = new Set();
  // Explicit "Tags: a, b, c" line
  const explicit = body.match(/^(?:\*\*|[-*]\s*)?tags\s*:\s*(.+)$/im);
  if (explicit) {
    explicit[1]
      .replace(/[*`]/g, '')
      .split(',')
      .map((t) => t.trim().toLowerCase())
      .filter((t) => t.length >= 2)
      .forEach((t) => tags.add(t));
  }
  // Backticked technical terms
  const backticks = `${title} ${body}`.matchAll(/`([a-zA-Z0-9_.\-/ ]{2,25})`/g);
  for (const m of backticks) {
    tags.add(m[1].trim().toLowerCase());
  }
  // Significant words from title
  const words = title
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4 && !STOP_WORDS.has(w));
  for (const w of words.slice(0, 6)) {
    tags.add(w);
  }
  return Array.from(tags).slice(0, 10);
}

export function parseMarkdownToDecisions(markdown, defaultCategory = 'AUTO', fileName = '') {
  const cleanMd = (markdown || '').replace(/\r\n/g, '\n').trim();
  if (!cleanMd) return [];

  // Split by H2 (## ) if multiple sections exist; otherwise treat whole doc as one decision
  const h2Matches = cleanMd.match(/^##\s+.+$/gm);
  let chunks = [];

  if (h2Matches && h2Matches.length >= 1) {
    const parts = cleanMd.split(/(?=^##\s+)/m);
    for (const part of parts) {
      const trimmed = part.trim();
      if (/^##\s+/.test(trimmed)) {
        chunks.push(trimmed);
      }
    }
  }

  if (chunks.length === 0) {
    chunks = [cleanMd];
  }

  const parsed = [];
  for (const chunk of chunks) {
    const lines = chunk.split('\n');
    let rawHeading = '';
    const bodyLines = [];

    for (const line of lines) {
      if (!rawHeading && /^#{1,3}\s+/.test(line)) {
        rawHeading = line.replace(/^#{1,3}\s+/, '').trim();
      } else {
        bodyLines.push(line);
      }
    }

    if (!rawHeading) {
      rawHeading = fileName
        ? fileName.replace(/\.md$/i, '').replace(/[-_]+/g, ' ')
        : 'Untitled Decision';
    }

    const body = bodyLines.join('\n').trim();
    if (!body && !rawHeading) continue;

    // Extract explicit ID prefix like "ADR-001: Title" or "SEC-002 - Title"
    let explicitId = '';
    let title = rawHeading;
    const idMatch = rawHeading.match(/^([A-Z]{2,5}-\d{1,4})\s*[:\-–—]\s*(.+)$/);
    if (idMatch) {
      explicitId = idMatch[1];
      title = idMatch[2].trim();
    }

    const fullText = `${title}\n${body}`;
    const category = detectCategory(fullText, defaultCategory);
    const status = /(status\s*:\s*(superseded|deprecated)|\((superseded|deprecated)\)|\[superseded\]|\[deprecated\])/i.test(
      fullText
    )
      ? 'Superseded'
      : 'Active';

    const dos = [];
    const donts = [];
    const forbiddenTerms = new Set();

    // Explicit forbidden / conflict triggers line
    const forbiddenMatch = body.match(
      /^(?:\*\*|[-*]\s*)?(?:forbidden|conflict triggers?|avoid terms?)\s*:\s*(.+)$/im
    );
    if (forbiddenMatch) {
      forbiddenMatch[1]
        .replace(/[*`]/g, '')
        .split(',')
        .map((t) => t.trim().toLowerCase())
        .filter((t) => t.length >= 3)
        .forEach((t) => forbiddenTerms.add(t));
    }

    // Extract Do's and Don'ts from bullets
    const summaryParagraphs = [];
    for (const rawLine of bodyLines) {
      const line = rawLine.trim();
      if (!line) continue;
      if (/^(?:\*\*|[-*]\s*)?(?:tags|status|category|forbidden|conflict triggers?)\s*:/i.test(line)) {
        continue;
      }
      if (/^#{1,4}\s+/.test(line)) {
        continue;
      }

      const bulletMatch = line.match(/^[-*•]\s+(.+)$/);
      if (bulletMatch) {
        const item = bulletMatch[1].replace(/^\*\*(.+?)\*\*\s*:?\s*/, '$1: ').trim();
        if (/^(don'?t|never|do not|avoid|forbid|prohibit|must not|no\s+)/i.test(item)) {
          donts.push(item.replace(/^don'?t\s*:\s*/i, '').trim());
          // Extract backticked terms on negative rules as automatic conflict triggers
          const negTicks = item.matchAll(/`([a-zA-Z0-9_.\-/ ]{3,30})`/g);
          for (const m of negTicks) {
            forbiddenTerms.add(m[1].trim().toLowerCase());
          }
        } else if (/^(do\b|must\b|always\b|use\b|enforce\b|require\b|ensure\b)/i.test(item)) {
          dos.push(item.replace(/^do\s*:\s*/i, '').trim());
        } else {
          dos.push(item);
        }
      } else {
        summaryParagraphs.push(line.replace(/\*\*/g, ''));
      }
    }

    const summary =
      summaryParagraphs.join(' ').slice(0, 500) ||
      dos[0] ||
      donts[0] ||
      title;

    const tags = extractAutoTags(title, body);

    parsed.push({
      id: explicitId,
      title,
      category,
      status,
      tags,
      summary,
      dos: dos.slice(0, 6),
      donts: donts.slice(0, 6),
      forbiddenTerms: Array.from(forbiddenTerms),
      sourceFile: fileName || 'markdown-import'
    });
  }

  return parsed;
}

export async function importMarkdownDecisions({ markdown, files, defaultCategory }) {
  const toImport = [];

  if (Array.isArray(files) && files.length > 0) {
    for (const f of files) {
      const text = decodeFileData(f.data);
      const aiItems = await aiParseMarkdown(text, defaultCategory);
      const items =
        aiItems && aiItems.length > 0
          ? aiItems.map((it) => ({ ...it, sourceFile: f.name }))
          : parseMarkdownToDecisions(text, defaultCategory, f.name);
      toImport.push(...items);
    }
  }

  if (markdown && markdown.trim()) {
    const aiItems = await aiParseMarkdown(markdown, defaultCategory);
    const items =
      aiItems && aiItems.length > 0
        ? aiItems.map((it) => ({ ...it, sourceFile: 'ai-import' }))
        : parseMarkdownToDecisions(markdown, defaultCategory, 'pasted.md');
    toImport.push(...items);
  }

  if (toImport.length === 0) {
    return { imported: [], decisions: await getDecisions() };
  }

  const existing = await getDecisions();
  const existingIds = new Set(existing.map((d) => d.id));
  const prefixMap = {
    Architecture: 'ADR',
    'Business Rule': 'BR',
    Security: 'SEC',
    'API Contract': 'API'
  };

  let counter = existing.length + 1;
  const createdList = [];

  for (const item of toImport) {
    let id = item.id;
    if (!id || existingIds.has(id)) {
      const prefix = prefixMap[item.category] || 'DEC';
      do {
        id = `${prefix}-${String(counter++).padStart(3, '0')}`;
      } while (existingIds.has(id));
    }
    existingIds.add(id);

    createdList.push({
      ...item,
      id,
      version: 1,
      updatedAt: new Date().toISOString()
    });
  }

  const updated = [...createdList, ...existing];
  await saveDecisions(updated);

  // Queue background publish to Confluence + full Jira ticket spec comments, links & labels
  try {
    await syncQueue.push({ body: { action: 'publish-and-sync' } });
  } catch (err) {
    console.error('[DecisionGuard] Queue push failed, running inline sync:', err);
    await syncAllBoardTickets(updated);
  }

  await logAuditEvent({
    source: isAiEnabled() ? 'AI Auto-Sync' : 'Auto-Sync',
    tool: 'import-and-sync-board',
    status: 'SYNCED',
    decisionIds: createdList.map((d) => d.id),
    summary: `Imported ${createdList.length} decision(s) & queued automatic Confluence publishing + Jira spec comments & labels.`
  });

  return { imported: createdList, decisions: updated };
}

const UPLOAD_PREFIX = 'upload:';

export async function saveUploadedDoc(name, content) {
  const docId = `doc-${Date.now().toString(36)}`;
  const record = {
    docId,
    name: name || 'uploaded.md',
    content: (content || '').slice(0, 60000),
    createdAt: new Date().toISOString()
  };
  await kvs.set(`${UPLOAD_PREFIX}${docId}`, record);
  return { docId, name: record.name, length: record.content.length };
}

export async function getUploadedDoc(docId) {
  if (!docId) return null;
  return kvs.get(`${UPLOAD_PREFIX}${docId}`);
}

export async function searchDecisions(query, category) {
  const decisions = await getDecisions();
  const q = (query || '').toLowerCase().trim();
  return decisions.filter((d) => {
    if (category && category !== 'ALL' && d.category.toLowerCase() !== category.toLowerCase()) {
      return false;
    }
    if (!q) return true;
    const hay = `${d.id} ${d.title} ${d.summary} ${(d.tags || []).join(' ')} ${(d.dos || []).join(' ')} ${(d.donts || []).join(' ')}`.toLowerCase();
    return q.split(/\s+/).some((word) => word.length >= 2 && hay.includes(word));
  });
}

export async function checkPlanCompliance(issueKey, proposedPlan) {
  const decisions = await getDecisions();
  const linkedIds = issueKey ? await getLinkedDecisionIds(issueKey) : [];
  const linkedSet = new Set(linkedIds);
  const planLower = (proposedPlan || '').toLowerCase();
  const compactPlan = normalizeCompact(planLower);

  const violations = [];
  const applicableDecisions = [];

  for (const d of decisions) {
    if (d.status !== 'Active') continue;
    const isLinked = linkedSet.has(d.id);
    const matchedTags = (d.tags || []).filter((t) => {
      const clean = t.toLowerCase();
      const compact = normalizeCompact(clean);
      return clean.length >= 2 && (planLower.includes(clean) || (compact.length >= 4 && compactPlan.includes(compact)));
    });
    if (isLinked || matchedTags.length > 0) {
      applicableDecisions.push({
        id: d.id,
        title: d.title,
        category: d.category,
        linkedToTicket: isLinked,
        dos: d.dos,
        donts: d.donts
      });
    }

    const triggered = (d.forbiddenTerms || []).filter((term) => {
      const clean = term.toLowerCase();
      const compact = normalizeCompact(clean);
      return clean.length >= 3 && (planLower.includes(clean) || (compact.length >= 4 && compactPlan.includes(compact)));
    });
    if (triggered.length > 0) {
      violations.push({
        decisionId: d.id,
        title: d.title,
        category: d.category,
        triggeredTerms: triggered,
        reason: `Proposed plan mentions forbidden term(s) [${triggered.join(', ')}] which violate ${d.id}: ${d.summary}`,
        requiredFix: (d.dos || [])[0] || d.summary
      });
    }
  }

  return {
    issueKey: issueKey || null,
    compliant: violations.length === 0,
    violationCount: violations.length,
    violations,
    applicableDecisions
  };
}

export async function getLinkedDecisionIds(issueKey) {
  const ids = await kvs.get(`${LINKS_PREFIX}${issueKey}`);
  return Array.isArray(ids) ? ids : [];
}

export async function setLinkedDecisionIds(issueKey, ids) {
  const unique = Array.from(new Set(ids));
  await kvs.set(`${LINKS_PREFIX}${issueKey}`, unique);
  await trackIssueKey(issueKey, unique);
  return unique;
}

const TRACKED_ISSUES_KEY = 'tracked:issues';
const AUDIT_LOG_KEY = 'audit:logs';
const MIGRATION_PREFIX = 'migration:';

async function trackIssueKey(issueKey, linkedIds) {
  if (!issueKey) return;
  const map = (await kvs.get(TRACKED_ISSUES_KEY)) || {};
  map[issueKey] = {
    key: issueKey,
    linkedIds: linkedIds || [],
    updatedAt: new Date().toISOString()
  };
  await kvs.set(TRACKED_ISSUES_KEY, map);
}

export async function logAuditEvent({ source, tool, issueKey, status, summary, decisionIds }) {
  const logs = (await kvs.get(AUDIT_LOG_KEY)) || [];
  const entry = {
    id: `evt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    source: source || 'MCP',
    tool: tool || 'unknown',
    issueKey: issueKey || null,
    status: status || 'SYNCED',
    summary: summary || '',
    decisionIds: decisionIds || []
  };
  const updated = [entry, ...logs].slice(0, 40);
  await kvs.set(AUDIT_LOG_KEY, updated);
  return entry;
}

export async function getAuditLogs() {
  const logs = await kvs.get(AUDIT_LOG_KEY);
  return Array.isArray(logs) ? logs : [];
}

export async function fetchRecentJiraIssues(maxResults = 25) {
  try {
    const res = await api
      .asApp()
      .requestJira(
        route`/rest/api/3/search/jql?jql=${'created >= -365d ORDER BY updated DESC'}&maxResults=${maxResults}&fields=summary,description,labels,issuetype,status`,
        { headers: { Accept: 'application/json' } }
      );
    if (!res.ok) {
      console.error('[DecisionGuard] Jira search/jql failed:', res.status, await res.text());
      return [];
    }
    const data = await res.json();
    const issues = Array.isArray(data.issues) ? data.issues : [];
    return issues.map((item) => ({
      key: item.key,
      summary: item.fields?.summary || '',
      description: extractTextFromAdf(item.fields?.description),
      labels: Array.isArray(item.fields?.labels) ? item.fields.labels : [],
      issueType: item.fields?.issuetype?.name || 'Task',
      status: item.fields?.status?.name || 'Unknown'
    }));
  } catch (err) {
    console.error('Error searching Jira issues:', err);
    return [];
  }
}

export async function supersedeAndMigrate(oldDecisionId, replacementDecisionId) {
  const decisions = await getDecisions();
  const oldDec = decisions.find((d) => d.id === oldDecisionId);
  if (!oldDec) {
    return { error: `Decision ${oldDecisionId} not found.` };
  }

  const prevStatus = oldDec.status;
  const prevSupersededBy = oldDec.supersededBy || null;

  const updatedDecisions = decisions.map((d) =>
    d.id === oldDecisionId
      ? {
          ...d,
          status: 'Superseded',
          supersededBy: replacementDecisionId || null,
          updatedAt: new Date().toISOString()
        }
      : d
  );
  await saveDecisions(updatedDecisions);

  // Gather all recent Jira issues + any tracked issues
  const recentIssues = await fetchRecentJiraIssues(25);
  const trackedMap = (await kvs.get(TRACKED_ISSUES_KEY)) || {};
  const issueMap = new Map();
  for (const iss of recentIssues) {
    issueMap.set(iss.key, iss);
  }
  for (const key of Object.keys(trackedMap)) {
    if (!issueMap.has(key)) {
      const fetched = await fetchJiraIssue(key);
      if (fetched?.key) issueMap.set(key, fetched);
    }
  }

  const rollbackLinks = {};
  const migratedIssues = [];

  for (const issue of issueMap.values()) {
    const currentLinks = await getLinkedDecisionIds(issue.key);
    const analysisBefore = analyzeIssueContext(issue, decisions, currentLinks);
    const wasLinkedToOld = currentLinks.includes(oldDecisionId);
    const matchedOld = analysisBefore.suggestedDecisions.some(
      (s) => s.decision.id === oldDecisionId
    );

    if (wasLinkedToOld || matchedOld) {
      rollbackLinks[issue.key] = currentLinks;
      let nextLinks = currentLinks.filter((id) => id !== oldDecisionId);
      if (replacementDecisionId && !nextLinks.includes(replacementDecisionId)) {
        nextLinks.push(replacementDecisionId);
      }
      await setLinkedDecisionIds(issue.key, nextLinks);

      const analysisAfter = analyzeIssueContext(issue, updatedDecisions, nextLinks);
      const newConflicts = analysisAfter.conflicts.filter(
        (c) => !replacementDecisionId || c.decisionId === replacementDecisionId
      );

      await syncIssueLabels(
        issue.key,
        issue.labels,
        analysisAfter.conflicts.length > 0,
        nextLinks.length > 0
      );

      migratedIssues.push({
        key: issue.key,
        summary: issue.summary,
        previousLinks: currentLinks,
        newLinks: nextLinks,
        hasConflict: newConflicts.length > 0,
        conflictReason: newConflicts[0]?.reason || null
      });
    }
  }

  const migrationId = `mig-${Date.now().toString(36)}`;
  await kvs.set(`${MIGRATION_PREFIX}${migrationId}`, {
    migrationId,
    oldDecisionId,
    prevStatus,
    prevSupersededBy,
    replacementDecisionId: replacementDecisionId || null,
    rollbackLinks,
    createdAt: new Date().toISOString()
  });

  await logAuditEvent({
    source: 'Hub',
    tool: 'blast-radius-migrate',
    status: 'MIGRATED',
    decisionIds: [oldDecisionId, ...(replacementDecisionId ? [replacementDecisionId] : [])],
    summary: `Superseded ${oldDecisionId}${replacementDecisionId ? ` → ${replacementDecisionId}` : ''}. Auto-migrated ${migratedIssues.length} Jira ticket(s).`
  });

  return {
    migrationId,
    oldDecisionId,
    replacementDecisionId: replacementDecisionId || null,
    totalScanned: issueMap.size,
    totalMigrated: migratedIssues.length,
    totalNewConflicts: migratedIssues.filter((m) => m.hasConflict).length,
    migratedIssues,
    decisions: updatedDecisions
  };
}

export async function undoMigration(migrationId) {
  const snapshot = await kvs.get(`${MIGRATION_PREFIX}${migrationId}`);
  if (!snapshot) {
    return { error: 'Migration snapshot not found or expired.' };
  }

  const decisions = await getDecisions();
  const restored = decisions.map((d) =>
    d.id === snapshot.oldDecisionId
      ? {
          ...d,
          status: snapshot.prevStatus || 'Active',
          supersededBy: snapshot.prevSupersededBy || null,
          updatedAt: new Date().toISOString()
        }
      : d
  );
  await saveDecisions(restored);

  for (const [issueKey, prevLinks] of Object.entries(snapshot.rollbackLinks || {})) {
    await setLinkedDecisionIds(issueKey, prevLinks);
  }

  await logAuditEvent({
    source: 'Hub',
    tool: 'blast-radius-undo',
    status: 'SYNCED',
    decisionIds: [snapshot.oldDecisionId],
    summary: `Rolled back migration ${migrationId} (${snapshot.oldDecisionId} restored to ${snapshot.prevStatus}).`
  });

  return {
    restored: true,
    migrationId,
    decisions: restored
  };
}

export async function getDashboardMetrics() {
  const decisions = await getDecisions();
  const auditLogs = await getAuditLogs();
  const recentIssues = await fetchRecentJiraIssues(20);

  let totalConflicts = 0;
  let guardedCount = 0;
  let compliantCount = 0;
  const issueOverview = [];

  for (const issue of recentIssues) {
    const linkedIds = await getLinkedDecisionIds(issue.key);
    const analysis = analyzeIssueContext(issue, decisions, linkedIds);
    const activeLinked = analysis.linkedDecisions.filter((d) => d.status === 'Active');
    if (activeLinked.length > 0) guardedCount++;
    if (analysis.conflicts.length > 0) {
      totalConflicts += analysis.conflicts.length;
    } else {
      compliantCount++;
    }
    issueOverview.push({
      key: issue.key,
      summary: issue.summary,
      status: issue.status,
      linkedIds: activeLinked.map((d) => d.id),
      conflictCount: analysis.conflicts.length,
      conflicts: analysis.conflicts.map((c) => c.decisionId)
    });
  }

  const complianceScore =
    recentIssues.length > 0
      ? Math.round((compliantCount / recentIssues.length) * 100)
      : 100;

  const categoryCounts = {
    Security: 0,
    Architecture: 0,
    'Business Rule': 0,
    'API Contract': 0
  };
  for (const d of decisions) {
    if (d.status === 'Active' && categoryCounts[d.category] !== undefined) {
      categoryCounts[d.category]++;
    }
  }

  const graphAnalysis = analyzeDecisionGraph(decisions, issueOverview);

  return {
    complianceScore,
    totalIssuesScanned: recentIssues.length,
    guardedCount,
    totalConflicts,
    categoryCounts,
    issueOverview,
    auditLogs,
    graphAnalysis
  };
}

function htmlToSimpleMarkdown(html) {
  if (!html) return '';
  return html
    .replace(/<h1[^>]*>(.*?)<\/h1>/gi, '\n# $1\n')
    .replace(/<h2[^>]*>(.*?)<\/h2>/gi, '\n## $1\n')
    .replace(/<h3[^>]*>(.*?)<\/h3>/gi, '\n### $1\n')
    .replace(/<li[^>]*>(.*?)<\/li>/gi, '\n- $1')
    .replace(/<code[^>]*>(.*?)<\/code>/gi, '`$1`')
    .replace(/<p[^>]*>(.*?)<\/p>/gi, '\n$1\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export async function listConfluencePages() {
  try {
    const res = await api
      .asApp()
      .requestConfluence(route`/wiki/api/v2/pages?limit=15&sort=-modified-date`, {
        headers: { Accept: 'application/json' }
      });
    if (!res.ok) {
      return {
        available: false,
        pages: [],
        message: 'Confluence is not connected on this site yet. Install DecisionGuard into Confluence or use .md / Rovo AI import.'
      };
    }
    const data = await res.json();
    const pages = (data.results || []).map((p) => ({
      id: p.id,
      title: p.title,
      status: p.status,
      spaceId: p.spaceId
    }));
    return { available: true, pages };
  } catch (err) {
    return {
      available: false,
      pages: [],
      message: 'Confluence API unavailable in this environment.'
    };
  }
}

export async function importConfluencePage(pageId, defaultCategory = 'AUTO') {
  const res = await api
    .asApp()
    .requestConfluence(route`/wiki/api/v2/pages/${pageId}?body-format=storage`, {
      headers: { Accept: 'application/json' }
    });
  if (!res.ok) {
    return { error: `Failed to fetch Confluence page ${pageId} (HTTP ${res.status}).` };
  }
  const page = await res.json();
  const storageHtml = page?.body?.storage?.value || '';
  const md = `# ${page.title}\n\n${htmlToSimpleMarkdown(storageHtml)}`;
  const result = await importMarkdownDecisions({
    markdown: md,
    defaultCategory
  });
  await logAuditEvent({
    source: 'Hub',
    tool: 'confluence-import',
    status: 'SYNCED',
    decisionIds: (result.imported || []).map((d) => d.id),
    summary: `Imported ${(result.imported || []).length} decision(s) from Confluence page "${page.title}".`
  });
  return { ...result, pageTitle: page.title };
}

const DEMO_SCENARIO_TICKETS = [
  {
    summary: 'OtoPazar: /api/v2/listings için Redis sliding window rate limiter ekle',
    description:
      'Araç ilan arama endpointi (/api/v2/listings) için paylaşımlı Redis sliding window hız sınırlayıcı middleware ekle ve limit aşımında HTTP 429 Retry-After dön.',
    expectation: 'COMPLIANT'
  },
  {
    summary: 'OtoPazar: Yetkili Galeri (Enterprise) hesapları için ilan limiti bypass kontrolü',
    description:
      'İlan oluşturma servisinde account.tier === "ENTERPRISE" kontrolü ile yetkili galerilerin 3 ilan limitinden muaf tutulmasını sağla.',
    expectation: 'COMPLIANT'
  },
  {
    summary: 'OtoPazar: Kapora ödeme servisinde PostgreSQL Idempotency-Key ve kuruş hesabı',
    description:
      'Araç kapora ve emanet (escrow) ödemelerini PostgreSQL transaction içinde tam sayı kuruş ve benzersiz Idempotency-Key ile işle.',
    expectation: 'COMPLIANT'
  },
  {
    summary: 'OtoPazar: Araç ilan fotoğrafı yüklemede otomatik plaka bulanıklaştırma',
    description:
      'Yüklenen 2. el araç fotoğraflarında plaka maskeleme (plate blur) çalıştır ve herkese açık API yanıtında şasi (VIN) son 6 hanesini gizle.',
    expectation: 'COMPLIANT'
  },
  {
    summary: 'OtoPazar: Satıcı giriş JWT tokenını localStorage içine kaydet',
    description:
      'Hızlı oturum açma için login sonrası kullanıcı JWT tokenını tarayıcı localStorage alanında sakla.',
    expectation: 'CONFLICT'
  },
  {
    summary: 'OtoPazar: Araç araması için in-memory rate limit ve galerilere 3 ilan limiti koy',
    description:
      'Node.js sunucusunda in-memory rate limiter kullan ve cap all users kuralıyla yetkili galerilere de 3 ilan limiti uygula.',
    expectation: 'CONFLICT'
  },
  {
    summary: 'OtoPazar: 500.000 TL aracı ekspertiz olmadan yayınla ve kapora tutarını float ile hesapla',
    description:
      'Hızlı ilan girişi için yüksek fiyatlı araçları ekspertiz olmadan yayına al ve kapora ödeme tutarını float for money ile hesapla.',
    expectation: 'CONFLICT'
  },
  {
    summary: 'OtoPazar: Yeni ekspertiz servisini /api/v1/ altında aç ve raw vin logla',
    description:
      'Yeni ekspertiz endpointini /api/v1/inspections olarak aç, hata mesajını plain text error dön ve debug için raw vin logla.',
    expectation: 'CONFLICT'
  }
];

export async function seedDemoJiraTickets(contextProjectKey = null) {
  // 0. Ensure OtoPazar decisions exist AND queue Confluence publishing automatically!
  const existingDecisions = await getDecisions();
  if (existingDecisions.length === 0) {
    await seedSampleDecisions();
    try {
      await syncQueue.push({ body: { action: 'publish-confluence' } });
    } catch (e) {
      await publishAllDecisionsToConfluence();
    }
  }

  // 1. Find the OtoPazar project (or active projectPage context) on this site
  const projRes = await api
    .asApp()
    .requestJira(route`/rest/api/3/project/search?maxResults=50`, {
      headers: { Accept: 'application/json' }
    });
  if (!projRes.ok) {
    return { error: `Could not list Jira projects (HTTP ${projRes.status}).` };
  }
  const projData = await projRes.json();
  const values = projData.values || [];
  const project =
    (contextProjectKey && values.find((p) => p.key === contextProjectKey)) ||
    values.find((p) => (p.name || '').toLowerCase().includes('otopazar')) ||
    values.find((p) => (p.projectTypeKey || '') === 'software') ||
    values[0];
  if (!project) {
    return { error: 'No Jira project found on this site. Create a Kanban board first.' };
  }

  // 2. Determine a valid issue type (prefer Task)
  let issueTypeName = 'Task';
  try {
    const metaRes = await api
      .asApp()
      .requestJira(route`/rest/api/3/project/${project.key}`, {
        headers: { Accept: 'application/json' }
      });
    if (metaRes.ok) {
      const meta = await metaRes.json();
      const types = (meta.issueTypes || []).filter((t) => !t.subtask);
      const preferred =
        types.find((t) => t.name === 'Task') ||
        types.find((t) => t.name === 'Story') ||
        types[0];
      if (preferred?.name) issueTypeName = preferred.name;
    }
  } catch (e) {
    // fallback to Task
  }

  // 3. Create the 8 scenario tickets (triggers will auto-link, label & comment!)
  const created = [];
  for (const ticket of DEMO_SCENARIO_TICKETS) {
    try {
      const res = await api.asApp().requestJira(route`/rest/api/3/issue`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          fields: {
            project: { key: project.key },
            summary: ticket.summary,
            issuetype: { name: issueTypeName },
            description: {
              type: 'doc',
              version: 1,
              content: [
                {
                  type: 'paragraph',
                  content: [{ type: 'text', text: ticket.description }]
                }
              ]
            }
          }
        })
      });
      if (res.ok) {
        const data = await res.json();
        created.push({
          key: data.key,
          summary: ticket.summary,
          expectation: ticket.expectation
        });
      }
    } catch (err) {
      console.error('Failed creating demo ticket:', err);
    }
  }

  await logAuditEvent({
    source: 'Hub',
    tool: 'seed-demo-scenario',
    status: 'SYNCED',
    summary: `Created ${created.length} ShopFlow scenario tickets in ${project.key} (4 compliant, 4 conflicting).`
  });

  return {
    projectKey: project.key,
    projectName: project.name,
    createdCount: created.length,
    created
  };
}

export async function linkDecisionToIssue(issueKey, decisionId) {
  const current = await getLinkedDecisionIds(issueKey);
  return setLinkedDecisionIds(issueKey, [...current, decisionId]);
}

export async function unlinkDecisionFromIssue(issueKey, decisionId) {
  const current = await getLinkedDecisionIds(issueKey);
  return setLinkedDecisionIds(
    issueKey,
    current.filter((id) => id !== decisionId)
  );
}

// Recursively extract plain text from Atlassian Document Format (ADF)
export function extractTextFromAdf(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (node.type === 'text' && typeof node.text === 'string') {
    return node.text;
  }
  if (Array.isArray(node.content)) {
    return node.content.map(extractTextFromAdf).filter(Boolean).join(' ');
  }
  return '';
}

export async function syncIssueLabels(
  issueKey,
  currentLabels,
  hasConflict,
  isGuarded,
  decisionIds = []
) {
  const existing = Array.isArray(currentLabels) ? currentLabels : [];
  // Keep user's custom labels; replace DecisionGuard-managed labels cleanly
  const isDgLabel = (l) =>
    l === 'decision-conflict' ||
    l === 'decision-guarded' ||
    /^(adr|sec|br|api|dec)-\d{1,4}$/i.test(l);
  const cleaned = existing.filter((l) => !isDgLabel(l));

  if (hasConflict) {
    cleaned.push('decision-conflict');
  } else if (isGuarded) {
    cleaned.push('decision-guarded');
  }

  for (const id of decisionIds) {
    const slug = String(id || '').toLowerCase().trim();
    if (slug && !cleaned.includes(slug)) {
      cleaned.push(slug);
    }
  }

  // Avoid infinite avi:jira:updated:issue loops by skipping if unchanged
  const beforeSorted = [...existing].sort().join(',');
  const afterSorted = [...cleaned].sort().join(',');
  if (beforeSorted === afterSorted) {
    return false;
  }

  try {
    const res = await api
      .asApp()
      .requestJira(route`/rest/api/3/issue/${issueKey}`, {
        method: 'PUT',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          fields: {
            labels: cleaned
          }
        })
      });
    if (!res.ok) {
      console.error(`[DecisionGuard] Label update failed for ${issueKey}:`, res.status);
    } else {
      console.log(`[DecisionGuard] Labels synced on ${issueKey}:`, cleaned.join(', '));
    }
    return res.ok;
  } catch (err) {
    console.error('[DecisionGuard] Error syncing Jira labels:', err);
    return false;
  }
}

function buildSpecCommentAdf(issueKey, activeGoverning, conflicts) {
  const hasConflicts = conflicts.length > 0;
  const content = [
    {
      type: 'heading',
      attrs: { level: 3 },
      content: [
        {
          type: 'text',
          text: hasConflicts
            ? `DecisionGuard: ${conflicts.length} Spec Conflict(s) & Governing Decisions`
            : `DecisionGuard: ${activeGoverning.length} Governing Spec(s) Attached`
        }
      ]
    }
  ];

  if (hasConflicts) {
    content.push({
      type: 'panel',
      attrs: { panelType: 'error' },
      content: conflicts.map((c) => ({
        type: 'paragraph',
        content: [
          { type: 'text', text: `${c.decisionId} (${c.category}): `, marks: [{ type: 'strong' }] },
          { type: 'text', text: `${c.reason} ` },
          { type: 'text', text: `Required fix: ${c.requiredFix}`, marks: [{ type: 'em' }] }
        ]
      }))
    });
  }

  if (activeGoverning.length > 0) {
    content.push({
      type: 'paragraph',
      content: [
        {
          type: 'text',
          text: `Governing Architecture & Business Specs for ${issueKey}:`,
          marks: [{ type: 'strong' }]
        }
      ]
    });

    content.push({
      type: 'bulletList',
      content: activeGoverning.map((dec) => {
        const inlineParts = [
          dec.confluenceUrl
            ? {
                type: 'text',
                text: `${dec.id}: ${dec.title}`,
                marks: [{ type: 'strong' }, { type: 'link', attrs: { href: dec.confluenceUrl } }]
              }
            : {
                type: 'text',
                text: `${dec.id}: ${dec.title}`,
                marks: [{ type: 'strong' }]
              },
          { type: 'text', text: ` [${dec.category}] — ${dec.summary}` }
        ];
        if (dec.dos?.length) {
          inlineParts.push({ type: 'text', text: ` | DO: ${dec.dos.join('; ')}` });
        }
        if (dec.donts?.length) {
          inlineParts.push({ type: 'text', text: ` | DON'T: ${dec.donts.join('; ')}` });
        }
        return {
          type: 'listItem',
          content: [{ type: 'paragraph', content: inlineParts }]
        };
      })
    });
  }

  content.push({
    type: 'paragraph',
    content: [
      {
        type: 'text',
        text: 'Synced automatically by DecisionGuard (Confluence ↔ Jira ↔ Rovo MCP).',
        marks: [{ type: 'em' }]
      }
    ]
  });

  return { type: 'doc', version: 1, content };
}

export async function upsertSpecCommentOnIssue(issueKey, activeGoverning, conflicts) {
  if (activeGoverning.length === 0 && conflicts.length === 0) return false;

  const fingerprint = JSON.stringify({
    gov: activeGoverning.map((d) => `${d.id}:${d.version || 1}:${d.confluenceUrl || ''}`).sort(),
    conf: conflicts.map((c) => `${c.decisionId}:${c.reason}`).sort()
  });

  const cacheKey = `spec-comment:${issueKey}`;
  const cached = await kvs.get(cacheKey);
  if (cached?.fingerprint === fingerprint && cached?.commentId) {
    return false;
  }

  const adfBody = buildSpecCommentAdf(issueKey, activeGoverning, conflicts);

  try {
    let commentId = cached?.commentId || null;
    if (commentId) {
      const updRes = await api
        .asApp()
        .requestJira(route`/rest/api/3/issue/${issueKey}/comment/${commentId}`, {
          method: 'PUT',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ body: adfBody })
        });
      if (updRes.ok) {
        await kvs.set(cacheKey, { commentId, fingerprint });
        console.log(`[DecisionGuard] Updated spec comment ${commentId} on ${issueKey}`);
        return true;
      }
      // If deleted manually, fall through to POST
      commentId = null;
    }

    const postRes = await api
      .asApp()
      .requestJira(route`/rest/api/3/issue/${issueKey}/comment`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ body: adfBody })
      });
    if (postRes.ok) {
      const data = await postRes.json();
      await kvs.set(cacheKey, { commentId: data.id, fingerprint });
      console.log(`[DecisionGuard] Posted spec comment ${data.id} on ${issueKey}`);
      return true;
    } else {
      console.error(`[DecisionGuard] Comment POST failed for ${issueKey}:`, postRes.status);
    }
  } catch (err) {
    console.error(`[DecisionGuard] upsertSpecCommentOnIssue error for ${issueKey}:`, err);
  }
  return false;
}

export async function attachConfluenceRemoteLinks(issueKey, governingDecisions) {
  for (const dec of governingDecisions) {
    if (!dec.confluenceUrl) continue;
    try {
      await api
        .asApp()
        .requestJira(route`/rest/api/3/issue/${issueKey}/remotelink`, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            globalId: `decision-guard:${dec.id}`,
            application: {
              type: 'com.atlassian.confluence',
              name: 'Confluence'
            },
            relationship: 'governed by spec',
            object: {
              url: dec.confluenceUrl,
              title: `${dec.id}: ${dec.title}`,
              summary: `[${dec.category}] ${dec.summary}`.slice(0, 200)
            }
          })
        });
    } catch (err) {
      console.error(`[DecisionGuard] Remote link failed for ${issueKey} -> ${dec.id}:`, err);
    }
  }
}

export async function enforceSpecsOnIssue(issueKey, decisionsOverride) {
  const decisions = decisionsOverride || (await getDecisions());
  if (decisions.length === 0) {
    console.log(`[DecisionGuard] enforceSpecsOnIssue(${issueKey}): no decisions in hub yet.`);
    return null;
  }

  const settings = await getAppSettings();
  const currentLinked = await getLinkedDecisionIds(issueKey);
  const issue = await fetchJiraIssue(issueKey);
  const analysis = await analyzeIssueWithAI(
    issue,
    decisions,
    currentLinked,
    settings.mcpTokenBudget
  );

  const newlyMatchedIds = [
    ...analysis.suggestedDecisions.map((s) => s.decision.id),
    ...analysis.conflicts.map((c) => c.decisionId)
  ];
  const mergedLinks = Array.from(new Set([...currentLinked, ...newlyMatchedIds]));
  if (mergedLinks.length !== currentLinked.length) {
    await setLinkedDecisionIds(issueKey, mergedLinks);
  }

  const activeGoverning = decisions.filter(
    (d) => d.status === 'Active' && mergedLinks.includes(d.id)
  );

  // 1. Sync Jira labels (respecting autoLabelJira & includeDecisionIdLabels settings)
  if (settings.autoLabelJira) {
    await syncIssueLabels(
      issueKey,
      issue.labels,
      analysis.conflicts.length > 0,
      activeGoverning.length > 0,
      settings.includeDecisionIdLabels ? activeGoverning.map((d) => d.id) : []
    );
  }

  // 2. Write / update structured specs comment on Jira ticket (respecting commentMode setting)
  if (
    settings.commentMode === 'all' ||
    (settings.commentMode === 'conflicts_only' && analysis.conflicts.length > 0)
  ) {
    await upsertSpecCommentOnIssue(issueKey, activeGoverning, analysis.conflicts);
  }

  // 3. Attach native Jira Remote Links to Confluence spec pages (respecting autoLinkConfluence)
  if (settings.autoLinkConfluence) {
    await attachConfluenceRemoteLinks(issueKey, activeGoverning);
  }

  if (activeGoverning.length > 0 || analysis.conflicts.length > 0) {
    await logAuditEvent({
      source: 'Auto-Sync',
      tool: 'enforce-specs',
      issueKey,
      status: analysis.conflicts.length > 0 ? 'BLOCKED' : 'PASS',
      decisionIds: activeGoverning.map((d) => d.id),
      summary:
        analysis.conflicts.length > 0
          ? `Wrote specs + ${analysis.conflicts.length} conflict alert(s) & labels to ${issueKey}.`
          : `Wrote ${activeGoverning.length} governing spec(s) + Confluence links & labels to ${issueKey}.`
    });
  }

  return {
    issueKey,
    linkedIds: activeGoverning.map((d) => d.id),
    conflictCount: analysis.conflicts.length
  };
}

export async function publishAllDecisionsToConfluence() {
  const decisions = await getDecisions();
  let publishedCount = 0;
  const updated = [];

  for (const dec of decisions) {
    const res = await publishDecisionToConfluence(dec);
    if (res.ok) {
      publishedCount++;
      updated.push({
        ...dec,
        confluencePageId: res.confluencePageId,
        confluenceUrl: res.confluenceUrl || dec.confluenceUrl || ''
      });
    } else {
      updated.push(dec);
    }
  }

  await saveDecisions(updated);
  await logAuditEvent({
    source: 'Confluence Sync',
    tool: 'publish-to-confluence',
    status: 'SYNCED',
    decisionIds: updated.map((d) => d.id),
    summary: `Published & labeled ${publishedCount}/${updated.length} decision spec(s) to Confluence.`
  });
  return { publishedCount, total: updated.length, decisions: updated };
}

export async function fetchJiraIssue(issueKey) {
  try {
    const res = await api
      .asApp()
      .requestJira(route`/rest/api/3/issue/${issueKey}?fields=summary,description,labels,issuetype,status`, {
        headers: { Accept: 'application/json' }
      });

    if (!res.ok) {
      return {
        key: issueKey,
        summary: '',
        description: '',
        labels: [],
        issueType: 'Task',
        status: 'Unknown'
      };
    }

    const data = await res.json();
    const fields = data.fields || {};
    return {
      key: data.key || issueKey,
      summary: fields.summary || '',
      description: extractTextFromAdf(fields.description),
      labels: Array.isArray(fields.labels) ? fields.labels : [],
      issueType: fields.issuetype?.name || 'Task',
      status: fields.status?.name || 'Unknown'
    };
  } catch (err) {
    console.error('Error fetching Jira issue:', err);
    return {
      key: issueKey,
      summary: '',
      description: '',
      labels: [],
      issueType: 'Task',
      status: 'Unknown'
    };
  }
}

function normalizeCompact(str) {
  return (str || '').toLowerCase().replace(/[\s_\-./]+/g, '');
}

const SEMANTIC_SYNONYMS = {
  localstorage: ['browserstorage', 'clientstorage', 'tarayicihafiza', 'tarayicida', 'webstorage'],
  sessionstorage: ['browserstorage', 'clientstorage'],
  inmemory: ['localmemory', 'ramcache', 'memorymap', 'yerelbellek'],
  floatformoney: ['floatingpoint', 'doubleforprice', 'ondalikpara'],
  logcreditcard: ['logcard', 'kredikartilog', 'printcard', 'carddebug']
};

export async function analyzeIssueWithAI(issue, decisions, linkedIds, maxTokens = 900) {
  const base = analyzeIssueContext(issue, decisions, linkedIds, maxTokens);
  const activeDecisions = decisions.filter((d) => d.status === 'Active');

  const aiResult = await aiAuditIssue(issue, activeDecisions);
  if (!aiResult) {
    return base;
  }

  // Merge AI semantic conflicts with deterministic conflicts (deduped by decisionId)
  const conflictMap = new Map();
  for (const c of base.conflicts) {
    conflictMap.set(c.decisionId, c);
  }
  for (const ac of aiResult.conflicts || []) {
    const dec = activeDecisions.find((d) => d.id === ac.decisionId);
    if (dec && !conflictMap.has(dec.id)) {
      conflictMap.set(dec.id, {
        decisionId: dec.id,
        decisionTitle: dec.title,
        category: dec.category,
        triggeredTerms: ['semantic-ai'],
        reason: ac.reason || `Semantically violates ${dec.id}: ${dec.summary}`,
        requiredFix: ac.requiredFix || (dec.dos || [])[0] || dec.summary
      });
    }
  }

  const mergedConflicts = Array.from(conflictMap.values());
  const linkedSet = new Set(linkedIds);
  const suggestedMap = new Map(base.suggestedDecisions.map((s) => [s.decision.id, s]));

  for (const relId of aiResult.relevantDecisionIds || []) {
    const dec = activeDecisions.find((d) => d.id === relId);
    if (dec && !linkedSet.has(dec.id) && !suggestedMap.has(dec.id)) {
      suggestedMap.set(dec.id, {
        decision: dec,
        score: 10,
        matchedKeywords: ['ai-semantic']
      });
    }
  }

  const mergedSuggested = Array.from(suggestedMap.values());
  await kvs.set(`ai-conflicts:${issue.key}`, mergedConflicts);

  return {
    ...base,
    suggestedDecisions: mergedSuggested,
    conflicts: mergedConflicts,
    mcpContextPack: {
      ...base.mcpContextPack,
      conflictAlerts: mergedConflicts,
      agentInstructions:
        mergedConflicts.length > 0
          ? 'STOP: Resolve the listed conflictAlerts with the team before implementing this ticket.'
          : 'Follow all governingDecisions (dos/donts) strictly when implementing this ticket.'
    }
  };
}

export async function syncAllBoardTickets(decisionsOverride) {
  const decisions = decisionsOverride || (await getDecisions());
  const issues = await fetchRecentJiraIssues(20);
  let conflictsFound = 0;

  for (const issue of issues) {
    const res = await enforceSpecsOnIssue(issue.key, decisions);
    if (res && res.conflictCount > 0) {
      conflictsFound += res.conflictCount;
    }
  }

  return { scanned: issues.length, conflictsFound };
}

export function analyzeIssueContext(issue, decisions, linkedIds, maxTokens = 900) {
  const haystack = `${issue.summary || ''} ${issue.description || ''} ${(issue.labels || []).join(' ')}`.toLowerCase();
  const compactHaystack = normalizeCompact(haystack);
  const linkedSet = new Set(linkedIds);

  // 1. Formal UNSAT Constraint Solver (deterministic mathematical proofs)
  const formalCheck = solveFormalConstraints(haystack, decisions);

  // 2. BM25 Information Retrieval Scoring across corpus
  const bm25Results = scoreDecisionsBM25(haystack, decisions);
  const bm25ById = new Map(bm25Results.map((r) => [r.decision.id, r]));

  const linkedDecisions = [];
  const suggestedDecisions = [];
  const conflictMap = new Map();

  // Seed conflictMap with formal UNSAT proofs first
  for (const proof of formalCheck.unsatProofs) {
    conflictMap.set(proof.decisionId, {
      decisionId: proof.decisionId,
      decisionTitle: proof.decisionTitle,
      category: proof.category,
      triggeredTerms: [proof.assertedValue],
      formalProof: proof.proof,
      reason: proof.proof,
      requiredFix: proof.requiredFix
    });
  }

  for (const decision of decisions) {
    const isLinked = linkedSet.has(decision.id);
    if (isLinked) {
      linkedDecisions.push(decision);
    }

    if (decision.status !== 'Active') {
      continue;
    }

    const bm25Entry = bm25ById.get(decision.id);
    const matchedKeywords = [];
    for (const tag of decision.tags || []) {
      const cleanTag = tag.toLowerCase().trim();
      const compactTag = normalizeCompact(cleanTag);
      if (
        cleanTag.length >= 2 &&
        (haystack.includes(cleanTag) ||
          (compactTag.length >= 4 && compactHaystack.includes(compactTag)))
      ) {
        matchedKeywords.push(cleanTag);
      }
    }

    const bm25Score = bm25Entry?.bm25 || 0;
    if (!isLinked && (matchedKeywords.length > 0 || bm25Score >= 0.8)) {
      suggestedDecisions.push({
        decision,
        score: Number((bm25Score + matchedKeywords.length * 0.5).toFixed(2)),
        bm25Score,
        matchedKeywords:
          matchedKeywords.length > 0
            ? matchedKeywords.slice(0, 5)
            : (bm25Entry?.matchedTerms || []).slice(0, 5)
      });
    }

    // Forbidden terms fallback (in addition to formal UNSAT proofs)
    if (!conflictMap.has(decision.id)) {
      const triggeredTerms = (decision.forbiddenTerms || []).filter((term) => {
        const clean = term.toLowerCase().trim();
        const compact = normalizeCompact(clean);
        const synonyms = SEMANTIC_SYNONYMS[compact] || [];
        return (
          clean.length >= 3 &&
          (haystack.includes(clean) ||
            (compact.length >= 4 && compactHaystack.includes(compact)) ||
            synonyms.some((syn) => compactHaystack.includes(syn)))
        );
      });

      if (triggeredTerms.length > 0) {
        conflictMap.set(decision.id, {
          decisionId: decision.id,
          decisionTitle: decision.title,
          category: decision.category,
          triggeredTerms,
          reason: `Ticket mentions "${triggeredTerms.join(', ')}" which violates ${decision.id}: ${decision.summary}`,
          requiredFix: (decision.dos || [])[0] || decision.summary
        });
      }
    }
  }

  suggestedDecisions.sort((a, b) => b.score - a.score);
  const conflicts = Array.from(conflictMap.values());

  // 3. 0/1 Knapsack Dynamic Programming MCP Context Pack Compiler
  const { mcpContextPack } = compileOptimalMcpPack({
    issue,
    allDecisions: decisions,
    linkedIds,
    conflicts,
    unsatProofs: formalCheck.unsatProofs,
    maxTokens
  });

  return {
    issue,
    linkedDecisions,
    suggestedDecisions,
    conflicts,
    unsatProofs: formalCheck.unsatProofs,
    mcpContextPack
  };
}
