# SpecGuard — Technical Architecture Specification

> **Document Purpose:** Single-file technical architecture reference for **SpecGuard**, a 100% TypeScript Atlassian Forge app built for **Codegeist 2026** (*Apps for Software Teams*, targeting the *Best Agents — Rovo/Assignable agents* and *Best app with Atlassian MCP* bonus prizes).

---

## 1. Architecture Principles & Non-Negotiable Constraints

1. **100% Runs on Atlassian (Zero External Keys & Zero `@forge/llm` Billing):**
   - No external LLM API keys, no third-party SaaS dependencies, no `permissions.external.fetch` egress.
   - Do **not** declare or call `@forge/llm` (Codegeist provides no Forge LLM credits).
   - Intelligence is split cleanly between a **zero-cost deterministic TypeScript engine** (instant background triggers) and **Atlassian Rovo** (`rovo:agent` + `rovo:skill` + `action`, native AI reasoning at zero extra API cost).
2. **No Private-Storage Context Trap (Dual-Channel MCP Visibility):**
   - Linked specs must never live *only* inside `@forge/kvs`.
   - Every approved guardrail is exposed via **two channels simultaneously**:
     1. **Forge-Hosted MCP Server (`rovo:mcp`)** — structured JSON tools directly callable on `mcp.atlassian.com`.
     2. **Native Jira Data** — Jira Remote Links + `Agent Context` custom field (or zero-config managed comment fallback).
3. **Single Shared Service Core:**
   - Event triggers, UI Kit resolvers, Rovo Actions, and `rovo:mcp` tools all delegate to the exact same `src/backend/services/*` modules to guarantee consistent scoring, override precedence, and sync behavior.
4. **Idempotent & Loop-Safe Execution:**
   - Every Jira write (Remote Links, `Agent Context`, managed comments) must be idempotent.
   - Every `avi:jira:updated:issue` invocation must check a content `sourceHash` before doing work to prevent infinite update loops.
5. **Judge-Proof Zero-Config Onboarding:**
   - Installing via a shared Forge installation link on a fresh Jira/Confluence site must work immediately—even before a custom field is configured—by falling back gracefully to a managed Jira comment, native Remote Links, and `rovo:mcp`.

---

## 2. System Context & Component Architecture

```mermaid
flowchart TB
    subgraph Confluence["Confluence Cloud"]
        CFPages["ADR / RFC / PRD / Security Pages\n(Labels: adr, rfc, prd, ba-spec,\narchitecture, design-doc, security-policy)"]
        CFMacro["Confluence Live Status Macro\n(Governed Tickets & Blast Radius)"]
        CFEvents["Confluence Page Events\n(avi:confluence:updated:page)"]
    end

    subgraph Jira["Jira Cloud"]
        JiraEvents["Jira Lifecycle Events\n(created / updated)"]
        JiraUI["Jira Issue Panel, Project Settings\n& SpecGuard Architect Hub"]
        JiraData["Native Issue Data\n• Remote Links (globalId)\n• Agent Context Custom Field\n• Managed Comment (Fallback)"]
    end

    subgraph RovoPlatform["Atlassian Rovo & Managed MCP"]
        RovoChat["Rovo Chat & Jira Automation"]
        AtlassianMCP["Atlassian Managed MCP Endpoint\n(mcp.atlassian.com)"]
    end

    subgraph ForgeApp["SpecGuard Forge App (Node.js TypeScript · Runs on Atlassian)"]
        subgraph EntryPoints["Entry Points"]
            Trigger["triggers/issueTrigger.ts\n& confluenceTrigger.ts"]
            PanelRes["resolvers/panelResolver.ts\n& settingsResolver.ts"]
            HubRes["resolvers/hubResolver.ts\n& macroResolver.ts"]
            RovoHandlers["rovo/actions.ts\n(Rovo Agent + rovo:mcp)"]
        end

        subgraph Frontend["Forge UI Kit & Atlassian Design System Custom UI"]
            IssuePanel["frontend/issue-panel\n& project-settings (UI Kit)"]
            ConfMacroUI["frontend/confluence-macro\n(Native UI Kit)"]
            ArchitectHub["static/architect-hub\n(Custom UI · --ds-* Tokens)"]
        end

        subgraph RovoAssets["Rovo Definitions"]
            AgentDef["rovo:agent (SpecGuard Architect)"]
            SkillDef["rovo:skill (adr-compliance-audit/SKILL.md)"]
            McpDef["rovo:mcp (4 MCP Tools + Telemetry)"]
        end

        subgraph CoreServices["Shared Backend Services"]
            ConfSvc["confluenceService.ts\n(CQL Pre-Filter + Text Normalizer)"]
            ScoreSvc["scoringService.ts\n(BM25 Relevance + Rule/Lifecycle Parser)"]
            ConflictSvc["conflictService.ts\n(Supersede & Contradiction Detector)"]
            MergeSvc["mergeService.ts\n(Override Precedence & Loop Guard)"]
            HubSvc["hubService.ts\n(Dependency Graph, Blast Radius & Audits)"]
            SyncSvc["jiraSyncService.ts\n(Remote Links + Field/Comment Sync)"]
            KvsSvc["kvsService.ts\n(@forge/kvs Persistence + Query)"]
        end

        KVS[("@forge/kvs")]
    end

    subgraph ExternalDev["Developer Environment"]
        CodingAgent["Coding Agent\n(Claude Code / Cursor / Gemini)"]
    end

    JiraEvents & CFEvents --> Trigger
    JiraUI --- IssuePanel & ArchitectHub
    CFMacro --- ConfMacroUI
    IssuePanel --> PanelRes
    ArchitectHub --> HubRes
    ConfMacroUI --> HubRes
    RovoChat --- AgentDef
    AgentDef --- SkillDef
    AgentDef --> RovoHandlers
    AtlassianMCP --- McpDef
    McpDef --> RovoHandlers

    Trigger & PanelRes & HubRes & RovoHandlers --> CoreServices
    ConfSvc <--> CFPages
    SyncSvc <--> JiraData
    KvsSvc <--> KVS

    CodingAgent <--> AtlassianMCP
    AtlassianMCP -->|Native Jira / Confluence Tools| JiraData & CFPages
```

### Component Responsibility Matrix

| Component | Path | Primary Responsibility |
| --- | --- | --- |
| **Issue Trigger** | `src/backend/triggers/issueTrigger.ts` | Listens to `avi:jira:created:issue` and `avi:jira:updated:issue`; enforces `sourceHash` loop guard; runs Layer 1 auto-link & sync. |
| **Confluence Trigger** | `src/backend/triggers/confluenceTrigger.ts` | Listens to `avi:confluence:updated:page`; proactively flags `latestPageVersion` Spec Drift on affected Jira tickets in KVS. |
| **Panel Resolver** | `src/backend/resolvers/panelResolver.ts` | Serves `jira:issuePanel`: loads issue state, runs manual Re-scan, handles Remove (deny-list), Search & Pin, auditable rule waivers, custom rules, and conflict resolution. |
| **Settings Resolver** | `src/backend/resolvers/settingsResolver.ts` | Serves `jira:projectSettingsPage`: loads/saves project settings & team terminology presets, lists Confluence spaces, creates `Agent Context` field, and runs 1-Click Full Demo Setup. |
| **Hub & Macro Resolvers** | `src/backend/resolvers/hubResolver.ts`, `macroResolver.ts` | Serve `jira:globalPage`, `jira:projectPage`, and Confluence `macro`: aggregate cross-ticket Dependency Map, Blast Radius, Compliance Ring, Waivers, and Compliance Reports. |
| **Rovo & MCP Handlers** | `src/backend/rovo/actions.ts` | Implements Forge `action` handlers backing `rovo:agent` and `rovo:mcp` (`get-issue-guardrails` with token telemetry, `search-architecture-specs`, `get-compliance-checklist`, `submit-compliance-report`). |
| **Confluence Service** | `src/backend/services/confluenceService.ts` | Executes space/label-scoped CQL queries, fetches page bodies (v2 API), strips markup into clean structured sections & metadata. |
| **Scoring & Rule Engine** | `src/backend/services/scoringService.ts` | Deterministic BM25/weighted keyword relevance scorer (`0–100`), multi-terminology classifier (`ADR`/`RFC`/`PRD`/`BA_SPEC`/`SECURITY`), lifecycle parser, and `MUST`/`MUST NOT` extractor. |
| **Conflict Service** | `src/backend/services/conflictService.ts` | Detects superseded-doc links and heuristic `MUST` vs `MUST NOT` contradictions with exact `conflictingRuleKeys`; merges with Rovo semantic conflict findings. |
| **Merge Service** | `src/backend/services/mergeService.ts` | Deterministic merge engine enforcing human override precedence (`MANUAL_PIN` > `removedPageIds` > `ROVO_AUDIT` > `AUTO_CQL`) and computing `sourceHash`. |
| **Hub Aggregation Service** | `src/backend/services/hubService.ts` | Pure aggregator building the Architect Hub overview (`complianceScore`, Blast Radius, Dependency Map edges, Waiver & Compliance audit logs) and Confluence Macro status. |
| **Jira Sync Service** | `src/backend/services/jiraSyncService.ts` | Idempotently reconciles Jira Remote Links (`globalId`), writes `Agent Context` custom field (handling Jira REST v3 ADF/text format), and maintains managed comment fallback. |
| **KVS Service** | `src/backend/services/kvsService.ts` | Typed CRUD & prefix-query (`listAllIssueStates`) wrapper around `@forge/kvs` with defaults, schema validation, and payload size hygiene. |
| **Markdown Formatter** | `src/shared/formatting.ts` | Pure function rendering `IssueSpecState` into the deterministic `<!-- SPECGUARD:MANAGED:v1 -->` Markdown contract (including `[CONFLICT]` markers, auditable waivers, and compliance reports). |
| **Architect Hub UI** | `static/architect-hub/` | Locally bundled Vite + React + TypeScript Custom UI using Atlassian Design System `--ds-*` theme tokens (`view.theme.enable()`) for the SVG Dependency Map, Blast Radius, Ticket Governance, and Audit & Waivers Log. |

---

## 3. End-to-End Runtime Flows

### Flow A: Automatic Ticket Created / Updated (Layer 1 — Zero-Cost Engine)

```mermaid
sequenceDiagram
    actor User as Developer / PM
    participant Jira as Jira Cloud
    participant Trig as issueTrigger.ts
    participant KVS as @forge/kvs
    participant Conf as confluenceService.ts
    participant Eng as scoring & conflictService
    participant Sync as jiraSyncService.ts

    User->>Jira: Create or Edit Ticket (Summary / Description)
    Jira->>Trig: avi:jira:created/updated:issue
    Trig->>Jira: GET /rest/api/3/issue/{key} (summary, description, labels, project)
    Trig->>KVS: Read settings:{projectKey} & issue:{key}:state
    Trig->>Trig: Compute sourceHash = sha256(summary + description)
    alt sourceHash === state.sourceHash (Triggered by our own sync!)
        Trig-->>Jira: Early Return (No-op — Loop Prevented)
    else Content Changed
        Trig->>Conf: CQL search configured spaces & labels (limit 25)
        Conf-->>Trig: Candidate pages + clean text sections + labels
        Trig->>Eng: Score relevance (BM25), extract MUST/MUST NOT, detect lifecycle & conflicts
        Eng-->>Trig: Scored docs + heuristic ConflictAlerts
        Trig->>Trig: Merge with state.pinnedPageIds & filter out state.removedPageIds
        Trig->>KVS: Save updated issue:{key}:state (including new sourceHash)
        opt settings.autoSync === true
            Trig->>Sync: Reconcile Remote Links + Write Agent Context (or Managed Comment)
            Sync->>Jira: Upsert/Delete Remote Links + Update Custom Field / Comment
        end
    end
```

### Flow B: Human-in-the-Loop Override (`jira:issuePanel`)

```mermaid
sequenceDiagram
    actor Dev as Engineer
    participant UI as jira:issuePanel (UI Kit)
    participant Res as panelResolver.ts
    participant KVS as @forge/kvs
    participant Sync as jiraSyncService.ts
    participant Jira as Jira Cloud

    Dev->>UI: Clicks "Remove" on false-positive ADR-005
    UI->>Res: invoke("removeDoc", { issueKey, pageId })
    Res->>KVS: Load issue:{issueKey}:state
    Res->>Res: Add pageId to removedPageIds[]; remove from docs[] & pinnedPageIds[]
    Res->>Res: Re-run conflictService on remaining active docs
    Res->>KVS: Persist updated state
    Res->>Sync: Sync updated state to Jira
    Sync->>Jira: DELETE remotelink?globalId=specguard:confluence:{pageId}
    Sync->>Jira: Update Agent Context field (or Managed Comment)
    Res-->>UI: Return updated IssueSpecState
    UI-->>Dev: Re-render panel cleanly
```

### Flow C: Deep Semantic Audit via Atlassian Rovo (`rovo:agent` + `rovo:skill`)

```mermaid
sequenceDiagram
    actor Dev as Engineer / Automation
    participant Rovo as SpecGuard Architect (rovo:agent + rovo:skill)
    participant Act as rovo/actions.ts
    participant Conf as confluenceService.ts
    participant KVS as @forge/kvs
    participant Sync as jiraSyncService.ts

    Dev->>Rovo: "Audit PROJ-12 for subtle ADR conflicts & refine guardrails"
    Rovo->>Act: action: get-issue-spec-state(issueKey="PROJ-12")
    Act-->>Rovo: Ticket text + current links + removedPageIds[] + settings
    Rovo->>Act: action: find-candidate-specs(projectKey="PROJ", query=...)
    Act->>Conf: CQL search + bounded page excerpts
    Conf-->>Act: Candidate ADR & BA pages
    Act-->>Rovo: Structured candidate list
    Note over Rovo: Applies adr-compliance-audit SKILL.md:<br/>1. Semantically matches docs<br/>2. Extracts nuanced MUST/MUST NOT rules<br/>3. Detects subtle cross-ADR conflicts
    Rovo->>Act: action: save-issue-guardrails(issueKey, docs, conflicts)
    Act->>KVS: Merge (strictly respecting removedPageIds[] & pinnedPageIds[]) + mark ROVO_AUDITED
    Act->>Sync: Reconcile Native Remote Links + Update Agent Context
    Act-->>Rovo: Sync confirmation + summary
    Rovo-->>Dev: Presents audit summary, detected conflicts & updated checklist
```

### Flow D: Coding Agent Execution via Forge-Hosted MCP (`rovo:mcp`)

```mermaid
sequenceDiagram
    actor Dev as Developer
    participant Agent as Claude Code / Cursor
    participant MCP as Atlassian Managed MCP (mcp.atlassian.com)
    participant SpecMCP as SpecGuard rovo:mcp Server
    participant Jira as Jira Cloud
    participant Conf as Confluence Cloud

    Dev->>Agent: "Implement PROJ-12"
    Agent->>MCP: Tool: specguard / get-issue-guardrails(issueKey="PROJ-12")
    MCP->>SpecMCP: Invoke mcpGetGuardrails(issueKey="PROJ-12")
    SpecMCP-->>MCP: JSON { docs[], pageIds[], mustRules[], mustNotRules[], conflicts[] }
    MCP-->>Agent: Structured Guardrails + Page IDs
    Agent->>MCP: Tool: Jira getJiraIssue(issueKey="PROJ-12")
    MCP->>Jira: Read issue description + Remote Links + Agent Context
    Jira-->>Agent: Full ticket requirements
    alt Unresolved HIGH Conflict Present
        Agent-->>Dev: Stops and asks human to resolve ADR conflict before coding
    else No Blocking Conflicts
        Agent->>MCP: Tool: Confluence getConfluencePage(pageId=...) for each active doc
        MCP->>Conf: Fetch full ADR / BA spec content
        Conf-->>Agent: Full specs
        Note over Agent: Writes compliant implementation
        Agent->>MCP: Tool: specguard / get-compliance-checklist(issueKey="PROJ-12")
        MCP->>SpecMCP: Invoke mcpGetChecklist(issueKey="PROJ-12")
        SpecMCP-->>Agent: Checklist items
        Agent-->>Dev: Delivers code + item-by-item MUST/MUST NOT pass report
    end
```

---

## 4. Codebase & Directory Architecture

```text
specguard/
├── manifest.yml                                  # Forge modules, scopes, resources & rovo metadata
├── package.json
├── tsconfig.json
└── src/
    ├── shared/
    │   ├── types.ts                              # Canonical TypeScript data models & RPC contracts
    │   ├── constants.ts                          # Default labels, markers, thresholds, stop-words
    │   └── formatting.ts                         # Pure Markdown & ADF builders for Agent Context
    ├── backend/
    │   ├── index.ts                              # Forge handler exports (manifest entrypoints)
    │   ├── triggers/
    │   │   └── issueTrigger.ts                   # created / updated event handler + loop guard
    │   ├── resolvers/
    │   │   ├── panelResolver.ts                  # @forge/resolver for jira:issuePanel
    │   │   └── settingsResolver.ts               # @forge/resolver for jira:projectSettingsPage
    │   ├── rovo/
    │   │   ├── actions.ts                        # Rovo Agent actions + rovo:mcp tool handlers
    │   │   ├── agentPrompt.txt                   # SpecGuard Architect system prompt
    │   │   └── skills/
    │   │       └── adr-compliance-audit/
    │   │           └── SKILL.md                  # Reusable rovo:skill specification
    │   └── services/
    │       ├── confluenceService.ts              # CQL pre-filter, space listing, page parser
    │       ├── scoringService.ts                 # BM25/weighted scorer, lifecycle & rule extractor
    │       ├── conflictService.ts                # Heuristic supersede & contradiction detection
    │       ├── mergeService.ts                   # Override merge precedence & SHA-256 sourceHash
    │       ├── jiraApiService.ts                 # Thin typed Jira REST v3 client (issue, fields, links, comments)
    │       ├── jiraSyncService.ts                # Idempotent Remote Links + Field/Comment sync
    │       └── kvsService.ts                     # @forge/kvs typed persistence & defaults
    └── frontend/
        ├── issue-panel/
        │   ├── index.tsx                         # UI Kit root + ForgeReconciler.render
        │   └── components/
        │       ├── AlertBanner.tsx               # Deprecated & Conflict SectionMessages
        │       ├── SpecCard.tsx                  # Doc card with badges, rules & Remove/Pin
        │       └── AddSpecPicker.tsx             # Live Confluence search & attach control
        └── project-settings/
            └── index.tsx                         # UI Kit settings form + 1-click field provisioning
```

**Dependency Rule (Strict One-Way Layering):**
`frontend/*` → *(Forge Bridge `invoke`)* → `resolvers/*` → `services/*` → `shared/*`
`triggers/*` & `rovo/*` → `services/*` → `shared/*`
Services must **never** import from `resolvers/`, `triggers/`, `rovo/`, or `frontend/`.

---

## 5. Core Algorithms & Engine Design

### 5.1 Confluence CQL Pre-Filter & Content Normalizer (`confluenceService.ts`)
1. **CQL Builder:**
   - Inputs: `spaces: string[]`, `labels: string[]`, optional `searchQuery?: string`.
   - Escapes double quotes cleanly.
   - Base query:
     ```text
     type = "page" AND label in ("adr", "ba-spec", "architecture")
     ```
   - If `spaces.length > 0`, appends `AND space in ("ENG", "ARCH")`.
   - If `searchQuery` is provided (from manual search or `search-architecture-specs` MCP tool), appends `AND (title ~ "<query>" OR text ~ "<query>")`.
   - Sorts by `ORDER BY lastmodified DESC` with `limit = 25` to protect Forge's 25-second timeout.
2. **Confluence API Strategy:**
   - Uses `GET /wiki/rest/api/content/search?cql=...&expand=body.storage,metadata.labels,space,version&limit=25` via `@forge/api` (`asApp()` for background triggers; `asUser()` for interactive user/MCP calls when appropriate—see Section 9).
3. **HTML/Storage Normalizer:**
   - Strips Confluence `<ac:*>` macros (while preserving macro body text for info/warning panels) and HTML tags.
   - Preserves heading boundaries (`<h1>`–`<h4>`) and list items (`<li>`) as newline-delimited structured text so the deterministic rule parser can reliably inspect sections.

### 5.2 Deterministic Relevance Scorer (`scoringService.ts`)
Designed to give fast, transparent, repeatable matching without any LLM call:
1. **Tokenization:** Lowercase, split on non-alphanumeric boundaries (keeping hyphenated tech terms like `rfc-7807`, `oauth2`, `drizzle-orm`), filter English stop words and tokens `< 2` chars.
2. **Weighted Ticket Term Vector:**
   - `summary` tokens: weight `3.0`
   - Jira `labels` & `components`: weight `2.5`
   - `description` tokens: weight `1.0`
3. **Document Matching Score:**
   - Compute IDF across the fetched candidate pool (`N` docs) so common words like `"system"` or `"service"` don't inflate scores while domain terms like `"webhook"`, `"idempotency"`, `"drizzle"`, `"audit"`, `"cancellation"` score strongly.
   - Apply BM25 term saturation (`k1 = 1.2`, `b = 0.75`) over page body + `2.5×` boost for title matches + `1.5×` boost for label matches.
   - Normalize raw score against theoretical max query weight into an integer **`0–100` confidence score**.
   - Keep candidates with `confidence >= settings.minConfidence` (default `45` for deterministic BM25, configurable up to `90`; Rovo audits return `0–100` semantic confidence).

### 5.3 Deterministic Lifecycle & `MUST` / `MUST NOT` Rule Extractor (`scoringService.ts`)
1. **Doc Type Classification:**
   - Label `adr` or title matching `/^ADR[-_\s]?\d+/i` → `ADR`
   - Label `ba-spec` / `ba` / `requirements` or title matching `/^BA[-_\s]?\d+/i` → `BA_SPEC`
   - Label `security` → `SECURITY`
   - Default → `ARCHITECTURE`
2. **Lifecycle Status Detection:**
   - Check labels (`deprecated`, `superseded`, `obsolete`, `draft`) and opening 600 chars for patterns:
     - `/status\s*:\s*superseded(?:\s+by\s+([A-Z]+-\d+|\d+))?/i` → `SUPERSEDED` (+ capture replacement reference!)
     - `/status\s*:\s*deprecated/i` or `[DEPRECATED]` in title → `DEPRECATED`
     - `/status\s*:\s*draft/i` or `[DRAFT]` in title → `DRAFT`
     - Otherwise → `ACTIVE`
3. **`MUST` / `MUST NOT` Extraction:**
   - Scans bullet points and sentences inside priority sections (`Decision`, `Guardrails`, `Constraints`, `Requirements`, `Rules`, `Acceptance Criteria`) first, then full body.
   - Lines matching `/\b(MUST NOT|SHALL NOT|DO NOT|NEVER|FORBIDDEN|PROHIBITED)\b/i` → `mustNotRules[]` (max 5 concise lines per doc).
   - Lines matching `/\b(MUST|SHALL|REQUIRED|ALWAYS)\b/i` (excluding negative matches) → `mustRules[]` (max 5 concise lines per doc).
   - Fallback: If an ADR is pure prose with no explicit `MUST` keywords, extract the first 2 sentences of the `Decision` section as a summary constraint and flag for optional Rovo enrichment.
   - Automatically transforms each `MUST` / `MUST NOT` rule into a checkable item in `verificationChecks[]`.

### 5.4 Two-Tier Conflict Detector (`conflictService.ts`)
1. **Tier 1 — Deterministic Checks (runs in Layer 1 on every scan/override):**
   - **Superseded Link Check:** If a linked doc has `lifecycleStatus === 'SUPERSEDED'` or `'DEPRECATED'`, emit a `MEDIUM` warning (and if its replacement ADR is also in the candidate pool, suggest linking it).
   - **Direct Polarity Check:** Extract proper/technical noun phrases from every `ACTIVE` doc's `mustRules` and `mustNotRules`. If Doc A's `mustRules` mandates term `T` (e.g., `REST`, `GraphQL`, `Prisma`, `Drizzle`, `JWT`, `Session`) while Doc B's `mustNotRules` forbids term `T`, emit a `HIGH` `ConflictAlert` (`detectedBy: 'HEURISTIC'`).
2. **Tier 2 — Rovo Semantic Conflict Audit:**
   - `SpecGuard Architect` (`rovo:agent` + `adr-compliance-audit/SKILL.md`) evaluates pairs of linked docs semantically and writes `ConflictAlert` records (`detectedBy: 'ROVO'`) via `save-issue-guardrails`.

### 5.5 Override Precedence & Loop Guard (`mergeService.ts`)
When merging freshly computed docs (`incomingDocs`) with existing persisted state (`existingState`):
1. **Deny-List Wins Over Auto-Discovery:** Any `pageId` present in `existingState.removedPageIds` is **never** re-added by `AUTO_CQL` or `ROVO_AUDIT`. (Only an explicit human click on **Search & Add** removes a `pageId` from `removedPageIds`.)
2. **Pinned Docs Always Persist:** Every `pageId` in `existingState.pinnedPageIds` is retained with `source: 'MANUAL_PIN'`, even if its BM25 score drops below threshold.
3. **Rovo Audit Enrichment Preserved:** If a `pageId` already has `source: 'ROVO_AUDIT'` and `sourceHash` hasn't changed, keep the richer Rovo rules unless the user explicitly clicks **Re-scan**.
4. **Loop Guard Hash:**
   ```ts
   sourceHash = sha256(`${normalize(issue.summary)}\n${normalize(issue.descriptionText)}\n${issue.labels.sort().join(',')}`);
   ```
   Updating `Agent Context`, Remote Links, or Comments does **not** alter `summary`, `description`, or `labels`, so `sourceHash` remains unchanged and the resulting `avi:jira:updated:issue` webhook terminates in <50ms.

---

## 6. Data Models, `@forge/kvs` Schema & Jira Sync Contracts

### 6.1 Canonical TypeScript Types (`src/shared/types.ts`)

```ts
export type DocType = 'ADR' | 'BA_SPEC' | 'ARCHITECTURE' | 'SECURITY';
export type LifecycleStatus = 'ACTIVE' | 'DEPRECATED' | 'SUPERSEDED' | 'DRAFT';
export type LinkSource = 'AUTO_CQL' | 'ROVO_AUDIT' | 'MANUAL_PIN';

export interface ProjectSettings {
  projectKey: string;
  spaces: string[];                // e.g., ["ENG", "ARCH"]; empty = all accessible spaces
  labels: string[];                // default: ["adr", "ba-spec", "architecture"]
  agentContextFieldId?: string;    // e.g., "customfield_10042" (optional)
  autoSync: boolean;               // default: true
  minConfidence: number;           // default: 45 (0-100)
  commentFallback: boolean;        // default: true (writes managed comment if custom field unset/inaccessible)
}

export interface MatchedDocResult {
  pageId: string;
  title: string;
  spaceKey: string;
  url: string;
  docType: DocType;
  lifecycleStatus: LifecycleStatus;
  supersededByRef?: string;
  confidence: number;              // 0-100
  source: LinkSource;
  rationale: string;
  mustRules: string[];
  mustNotRules: string[];
  verificationChecks: string[];
  pageVersion?: number;
}

export interface ConflictAlert {
  id: string;
  severity: 'HIGH' | 'MEDIUM';
  pageIds: string[];
  summary: string;
  recommendation: string;
  detectedBy: 'HEURISTIC' | 'ROVO';
}

export interface IssueSpecState {
  issueKey: string;
  projectKey: string;
  docs: MatchedDocResult[];
  conflicts: ConflictAlert[];
  pinnedPageIds: string[];
  removedPageIds: string[];
  sourceHash: string;
  managedCommentId?: string;
  syncedTarget: 'CUSTOM_FIELD' | 'MANAGED_COMMENT' | 'REMOTE_LINKS_ONLY' | 'NONE';
  auditLevel: 'AUTO_CQL' | 'ROVO_AUDITED';
  lastSyncedAt?: string;
  lastError?: string;
}
```

### 6.2 `@forge/kvs` Key Design & Size Discipline
- Forge KVS enforces a **240 KB per-key value limit**.
- **Rule:** Never store raw Confluence HTML/body text inside `@forge/kvs`! Store only normalized metadata, rule strings (capped at 5 `mustRules` + 5 `mustNotRules` per doc, max 220 chars each), and conflict alerts. Typical `IssueSpecState` payload: **3–12 KB** (< 5% of limit).
- **Keys:**
  - `settings:${projectKey}` → `ProjectSettings`
  - `issue:${issueKey}:state` → `IssueSpecState`

### 6.3 Native Jira Sync Specification (`jiraSyncService.ts`)

1. **Idempotent Remote Links Reconciliation:**
   - Fetch existing links: `GET /rest/api/3/issue/{issueKey}/remotelink`.
   - Identify SpecGuard-managed links by prefix `globalId.startsWith('specguard:confluence:')`.
   - For each desired doc in `state.docs`: `POST /rest/api/3/issue/{issueKey}/remotelink` with:
     ```json
     {
       "globalId": "specguard:confluence:{pageId}",
       "application": { "type": "com.atlassian.confluence", "name": "Confluence (SpecGuard)" },
       "relationship": "governed by",
       "object": {
         "url": "{doc.url}",
         "title": "[{doc.docType}] {doc.title} ({doc.lifecycleStatus})",
         "summary": "{doc.rationale}"
       }
     }
     ```
     *(Jira treats matching `globalId` as an idempotent upsert!)*
   - For any existing SpecGuard `globalId` no longer in `state.docs`: `DELETE /rest/api/3/issue/{issueKey}/remotelink?globalId=...`.

2. **`Agent Context` Custom Field + Zero-Config Managed Comment Fallback:**
   - Render deterministic Markdown via `formatAgentContextMarkdown(state)` starting with `<!-- SPECGUARD:MANAGED:v1 -->`.
   - **Primary Path (`settings.agentContextFieldId` is configured):**
     - `PUT /rest/api/3/issue/{issueKey}` with `{ fields: { [agentContextFieldId]: toAdfDocument(markdown) } }` (Jira Cloud v3 multi-line text / Paragraph fields accept Atlassian Document Format; if Jira returns `400` expecting a plain string or field not on edit screen, catch and fall back cleanly!).
   - **Fallback Path (no custom field configured OR field not on project edit screen, and `commentFallback: true`):**
     - If `state.managedCommentId` exists: `PUT /rest/api/3/issue/{issueKey}/comment/{managedCommentId}` with ADF body.
     - Else: scan existing comments for marker `SPECGUARD:MANAGED:v1`; if found, update it; otherwise `POST /rest/api/3/issue/{issueKey}/comment` and save returned `id` into `state.managedCommentId`.
     - Result: **zero duplicate comments ever**, and **zero-config judge onboarding works immediately**.

---

## 7. Forge Manifest, `rovo:mcp` & `rovo:skill` Contracts

### 7.1 `rovo:mcp` Tool Contracts (Exposed on `mcp.atlassian.com`)

| Tool Key | Name | Input JSON Schema | Output JSON Shape |
| --- | --- | --- | --- |
| `mcp-get-issue-guardrails` | `Get Issue Guardrails` | `{ issueKey: string }` | `{ issueKey, auditLevel, activeSpecs: [{ pageId, title, docType, url, mustRules, mustNotRules }], warnings: [{ pageId, title, lifecycleStatus, supersededByRef }], conflicts: ConflictAlert[], instruction: string }` |
| `mcp-search-specs` | `Search Architecture Specs` | `{ projectKey: string, query: string }` | `{ projectKey, query, results: [{ pageId, title, docType, lifecycleStatus, confidence, url, mustRules, mustNotRules }] }` |
| `mcp-get-checklist` | `Get Compliance Checklist` | `{ issueKey: string }` | `{ issueKey, hasBlockingConflicts: boolean, conflicts: ConflictAlert[], checklist: [{ id, pageId, docTitle, ruleType: 'MUST' \| 'MUST_NOT', requirement: string }] }` |

### 7.2 Rovo Agent Actions (`rovo/actions.ts`)
- **`find-candidate-specs` (`GET`):** Inputs `{ projectKey, query? }` → runs `confluenceService.searchCandidates()` and returns bounded excerpts (~2,000 chars each) so Rovo can inspect prose without overflowing context.
- **`get-issue-spec-state` (`GET`):** Inputs `{ issueKey }` → fetches Jira issue summary/description + current `IssueSpecState` from KVS (including `removedPageIds` and `pinnedPageIds`).
- **`save-issue-guardrails` (`UPDATE`):** Inputs `{ issueKey, docsJson, conflictsJson }` → validates payload, merges via `mergeService` (honoring `removedPageIds`), sets `auditLevel: 'ROVO_AUDITED'`, persists to KVS, and invokes `jiraSyncService.syncIssue()`.

### 7.3 Reusable Rovo Skill (`src/backend/rovo/skills/adr-compliance-audit/SKILL.md`)
Defines a portable, reusable 5-step governance audit workflow for any Rovo agent:
1. Call `get-issue-spec-state` for the target Jira issue.
2. Call `find-candidate-specs` for the issue's project and key technical terms.
3. Evaluate every candidate against the ticket: filter irrelevant pages, identify `DEPRECATED`/`SUPERSEDED` docs, extract crisp `MUST` / `MUST NOT` rules from prose, and cross-check every pair of active docs for contradictions.
4. Respect human overrides (`removedPageIds` must never be re-proposed unless explicitly asked).
5. Call `save-issue-guardrails` to sync updated guardrails to Jira and return a clear human-readable audit report.

### 7.4 Required Forge Permission Scopes

| Scope | Why Needed |
| --- | --- |
| `read:jira-work` | Read issue summary, description, labels, remote links, and comments. |
| `write:jira-work` | Upsert/delete remote links, update `Agent Context` custom field, manage fallback comment. |
| `manage:jira-configuration` | 1-click creation/listing of the `Agent Context` custom field in Project Settings (`POST /rest/api/3/field`, `GET /rest/api/3/field`). |
| `read:page:confluence` | Fetch Confluence page bodies & versions. |
| `read:content:confluence` | Read Confluence page labels & content metadata. |
| `read:space:confluence` | List Confluence spaces in Project Settings. |
| `search:confluence` | Execute CQL queries across Confluence spaces. |
| `storage:app` | Read/write `@forge/kvs` settings, override memory, and `sourceHash`. |

---

## 8. Frontend Architecture (Forge UI Kit — `@forge/react`)

### 8.1 `jira:issuePanel` (`src/frontend/issue-panel/index.tsx`)
- **Resolver RPC Methods (`panelResolver.ts`):**
  - `getIssueState({ issueKey, projectKey })` → returns `IssueSpecState` + `ProjectSettings` summary (if no state exists yet, lazily triggers an initial scan!).
  - `rescanIssue({ issueKey, projectKey })` → runs full CQL + scoring + conflict check + Jira sync.
  - `removeDoc({ issueKey, projectKey, pageId })` → adds to `removedPageIds`, re-evaluates conflicts, re-syncs Jira.
  - `searchDocs({ projectKey, query })` → live Confluence search for manual attachment.
  - `pinDoc({ issueKey, projectKey, pageId })` → removes from `removedPageIds`, adds to `pinnedPageIds`, extracts rules, re-syncs Jira.
- **UI States:**
  - *Loading:* `<Spinner />` with descriptive status (`Scanning Confluence specs...`).
  - *Empty:* Friendly empty state explaining configured spaces/labels + **Re-scan** and **Search & Add** buttons.
  - *Populated:* Conflict/Deprecated `<SectionMessage appearance="warning|error" />` → Linked Spec cards with `<Lozenge>` badges (`ADR`, `BA SPEC`, `ACTIVE`, `DEPRECATED`, confidence %, `Auto-CQL` vs `Rovo Audited`) → collapsible/clear `MUST` / `MUST NOT` lists → **Remove** / **Pin** actions.
  - *Error:* Actionable `<SectionMessage appearance="error" />` with retry button.

### 8.2 `jira:projectSettingsPage` (`src/frontend/project-settings/index.tsx`)
- **Resolver RPC Methods (`settingsResolver.ts`):**
  - `getProjectSettings({ projectKey })` → returns `ProjectSettings`, available Confluence spaces, and available Jira multi-line text fields.
  - `saveProjectSettings({ projectKey, settings })` → validates and persists to `settings:{projectKey}`.
  - `createAgentContextField({ projectKey })` → calls `POST /rest/api/3/field` to create a standard Paragraph (`textarea`) field named `Agent Context (SpecGuard)`, binds its ID to project settings, and notifies the admin if they want to add it to a screen (while keeping Managed Comment Fallback active automatically!).

---

## 9. Security, Performance & Reliability

### 9.1 Execution Context (`asApp()` vs `asUser()`)
- **Background Event Triggers (`issueTrigger.ts`):** Must use `api.asApp()` because triggers run asynchronously without an interactive user session; strictly scoped to the `spaces[]` and `labels[]` configured by the project admin.
- **Interactive UI Resolvers, Rovo Actions & `rovo:mcp` Tools:** Use `api.asUser()` for Confluence search/reads wherever supported so a user or coding agent never reads Confluence pages outside their own Atlassian permissions; use `api.asApp()` for `@forge/kvs` and background metadata operations.

### 9.2 Performance Budgets & Forge Limits
- **Forge Sync Function Timeout:** 25 seconds.
  - *Budget:* CQL search (`limit=25`, ~1–2s) + in-memory BM25 scoring & rule parsing (<100ms) + Jira Remote Link/Field sync (~1–2s) = **~2–4 seconds total** (well within 25s).
- **Confluence Payload Hygiene:** Cap text parsed per page at 20,000 chars for deterministic scoring and 2,000 chars per candidate returned to Rovo Actions.
- **Resilience:** Wrap every individual Confluence page parse and Remote Link upsert in safe error handling so one malformed page never crashes the entire issue scan.
