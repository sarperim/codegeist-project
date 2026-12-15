# SpecGuard *(Working Title)* — Codegeist 2026 Project Outline

> **One-liner:** A 100% Atlassian-native Forge app (**zero external API keys, zero Forge LLM charges**) that automatically links Confluence ADRs and BA specs to Jira tickets, extracts enforceable `MUST` / `MUST NOT` guardrails, flags deprecated or conflicting decisions via **Atlassian Rovo**, and exposes structured guardrails to coding agents (Claude Code, Cursor, etc.) through both **native Jira data** and its own **Forge-hosted MCP Server (`rovo:mcp`)**.

---

## 0. Codegeist 2026 Competition Alignment

- **Hackathon:** Codegeist 2026 — *"Build with context. Ship with confidence."*
- **Deadline:** **Dec 22, 2026 @ 11:00 PM GMT+3** (12:00 PM PST)
- **Primary Category:** **Apps for Software Teams** ($15K / $8K / $5K)
- **Target Bonus Prizes (2 High-ROI Targets):**
  1. **Best Agents — Rovo/Assignable agents ($1,500):** Built with `rovo:agent`, reusable `rovo:skill` (`SKILL.md`), and `action` modules.
  2. **Best app with Atlassian MCP ($1,500):** Built with Forge's native `rovo:mcp` module exposing custom SpecGuard MCP tools on `mcp.atlassian.com`.
- **Cost & Security Profile:** **100% Runs on Atlassian** — no external LLM API keys, no external data egress, and **no `@forge/llm` usage** (avoiding Forge LLM billing since Codegeist does not provide Forge LLM credits).
- **Team & Stack:** 2 Engineers + Agentic SDLC | 100% TypeScript | Atlassian Forge (`nodejs22.x` / `nodejs24.x`), Forge UI Kit (`@forge/react`), `@forge/kvs`, `@forge/api`, `rovo:agent`, `rovo:skill`, `rovo:mcp`.
- **Required Deliverables:**
  - Public Forge **Installation Link** (*Developer Console → Start sharing your app*) with zero-config judge onboarding.
  - Public **YouTube Demo Video (< 5 minutes)** showcasing end-to-end flow + Rovo Agent/Skill + Forge MCP server.
  - Devpost write-up identifying category, both bonus prizes, and technology explanation.

---

## 1. Problem & Solution

### The Problem
AI coding agents (Claude Code, Cursor, Windsurf, Copilot) pull work from Jira tickets, which usually describe *what* to build—not *how* the organization decided to build it. Architectural Decision Records (ADRs), Business Analysis (BA) specs, and security standards live in Confluence. Without explicit pointers and guardrails attached to the ticket, agents fall back on generic training defaults and silently violate team architecture (wrong ORM, missing idempotency, deprecated auth flow, skipped audit logging).

### The Solution
**SpecGuard** turns Confluence governance into machine-enforceable context for both humans and coding agents—without external API keys or locked-away Forge storage:

1. **Instant Zero-Cost Background Auto-Linking (CQL + Deterministic Scoring Engine):** When a Jira ticket is created or updated, a Forge event trigger pre-filters Confluence via CQL (configured spaces + `adr`, `ba-spec`, `architecture` labels), ranks candidates with a fast TypeScript BM25/keyword scorer, detects `Deprecated`/`Superseded` lifecycle markers, and parses structured `MUST` / `MUST NOT` rules—in under 2 seconds at **$0 LLM cost**.
2. **Deep Semantic AI Audits via Atlassian Rovo (`rovo:agent` + `rovo:skill` + `action`):** Our **SpecGuard Architect** Rovo Agent (backed by a reusable `adr-compliance-audit` `rovo:skill` and Forge Actions) performs deep semantic matching, catches subtle cross-ADR contradictions, refines `MUST` / `MUST NOT` checklists, and writes approved updates straight back to Jira—usable both in **Rovo Chat** and via a 1-rule **Jira Automation → Rovo Agent** workflow.
3. **Human-in-the-Loop Control (`jira:issuePanel` in Forge UI Kit):** Engineers inspect linked specs, confidence scores, lifecycle badges, extracted rules, and conflict alerts directly on the Jira issue—with one-click **Remove** (persisted in `@forge/kvs` deny-list), **Search & Add**, and **Re-scan**.
4. **Dual-Channel MCP Visibility (`rovo:mcp` + Native Jira Sync):**
   - **Forge-Hosted MCP Server (`rovo:mcp`):** Exposes structured tools (`get-issue-guardrails`, `search-architecture-specs`, `get-compliance-checklist`) natively via `mcp.atlassian.com` for Cursor, Claude Code, and Rovo Studio agents.
   - **Native Jira Data Sync:** Also writes **Jira Remote Links** + a structured Markdown **`Agent Context`** custom field (with automatic managed-comment fallback for zero-config judge installs) so even generic Jira MCP reads surface every Confluence Page ID and constraint.

---

## 2. System Architecture

### Zero-External-Key AI Architecture (CQL + Deterministic Engine + Rovo + Forge MCP)

Instead of paying for `@forge/llm` or managing external API keys, intelligence is cleanly split into two complementary Atlassian-native layers over one shared TypeScript service core:

| Layer | Trigger / Entry Point | How It Works | Cost / Egress |
| --- | --- | --- | --- |
| **Layer 1: Instant Auto-Linker** | `avi:jira:created:issue`, `avi:jira:updated:issue`, UI **Re-scan** | Confluence CQL pre-filter → TypeScript BM25/keyword relevance scorer → Lifecycle (`Deprecated`/`Superseded`) & `MUST`/`MUST NOT` parser → Heuristic conflict check → Native Jira Sync | **$0** / Zero egress |
| **Layer 2: Deep AI Audit & Reasoning** | **Rovo Chat** (`SpecGuard Architect`) or **Jira Automation → Rovo Agent** | `rovo:agent` + reusable `rovo:skill` invokes shared Forge `action`s to semantically evaluate nuanced requirements, catch subtle contradictions across ADRs, refine checklists, and call `save-issue-guardrails` | **$0 extra** (native Rovo) / Zero egress |
| **Layer 3: Coding Agent Bridge** | Cursor / Claude Code / Rovo Studio via **`mcp.atlassian.com`** | Calls SpecGuard's **`rovo:mcp`** tools directly for structured JSON guardrails **AND/OR** reads native Jira Remote Links + `Agent Context` + fetches full Confluence pages by Page ID | **$0** / Native Atlassian MCP |

### Architecture Diagram

```mermaid
flowchart LR
    subgraph Confluence["Confluence Cloud"]
        Docs["ADR & BA Spec Pages\n(Labels: adr, ba-spec, architecture)"]
    end

    subgraph Forge["SpecGuard Forge App (100% TypeScript · Zero External Keys)"]
        Triggers["Jira Event Triggers\n(created / updated)"]
        UI["Forge UI Kit\n• jira:issuePanel\n• jira:projectSettingsPage"]
        Rovo["Rovo AI Layer\n• rovo:agent (SpecGuard Architect)\n• rovo:skill (ADR Audit SKILL.md)\n• Forge actions"]
        MCPMod["Forge MCP Server\n• rovo:mcp module\n(get-issue-guardrails,\nsearch-architecture-specs,\nget-compliance-checklist)"]
        Core["Shared TypeScript Engine\n1. Confluence CQL Pre-Filter\n2. BM25 Relevance & Rule Parser\n3. Lifecycle & Conflict Detector\n4. Native Jira Sync Engine"]
        KVS[("@forge/kvs\n• Project Settings\n• Human Overrides\n• Content Hash Guard")]
    end

    subgraph Jira["Jira Cloud (Native Readable Data)"]
        Issue["Jira Issue\n• Native Remote Links\n• Agent Context Custom Field\n  (or Managed Comment Fallback)"]
    end

    subgraph Dev["Developer IDE / CLI"]
        MCP["Atlassian Managed MCP\n(mcp.atlassian.com)"]
        Agent["Coding Agent\n(Claude Code / Cursor)"]
    end

    Triggers --> Core
    UI --> Core
    Rovo <--> Core
    MCPMod --> Core
    Core <--> Docs
    Core <--> KVS
    Core --> Issue

    Agent <--> MCP
    MCP -->|Custom SpecGuard Tools| MCPMod
    MCP -->|Native Jira Read| Issue
    MCP -->|Full Page Fetch by Page ID| Docs
```

---

## 3. Core Features & Specifications

### 3.1 Confluence CQL Pre-Filter & Deterministic Scoring Engine
- Reads project configuration from `@forge/kvs` (`spaces[]`, `labels[]`, `maxCandidates`).
- Runs a targeted Confluence CQL query via `@forge/api`:
  ```text
  type = "page" AND space in ("ENG", "ARCH") AND label in ("adr", "ba-spec", "architecture")
  ```
- Fetches candidate metadata (`id`, `title`, `spaceId`, `version`, `_links.webui`, labels) and strips Confluence storage/ADF markup into clean sections.
- **Deterministic Relevance Scoring (`scoringService.ts`):**
  - Tokenizes Jira `summary` (3.0x weight), `labels`/`components` (2.5x weight), and `description` (1.0x weight) with stop-word filtering.
  - Computes BM25 / weighted overlap + title boost against each Confluence page to produce a normalized **0–100% confidence score**.
- **Deterministic `MUST` / `MUST NOT` Extraction (`ruleParser.ts`):**
  - Extracts explicit rule lines from ADR/BA sections (`Decision`, `Constraints`, `Requirements`, `Guardrails`, and lines containing `MUST`, `MUST NOT`, `NEVER`, `DO NOT`, `REQUIRED`).
  - Generates clean, testable **Self-Verification Checklist** items automatically—and lets **Rovo** enrich/refine them with deeper semantic reasoning on demand or via Automation.

### 3.2 Status & Conflict Alerts
- **Lifecycle Detection (Automatic + Rovo):**
  - Inspects Confluence labels (`deprecated`, `superseded`, `draft`, `obsolete`), title prefixes (`[DEPRECATED]`), and status headers (`Status: Superseded by ADR-002`).
  - Flags deprecated/superseded pages with a warning lozenge, excludes them from active `MUST` enforcement by default, and suggests linking the replacement ADR.
- **Conflict Detection (2-Tier):**
  - **Tier 1 (Deterministic Heuristic):** Flags conflicting technology/policy mandates across linked docs (e.g., Page A has `MUST` mentioning term `X` while Page B has `MUST NOT` mentioning term `X`, or two active ADRs claim ownership of the same decision category).
  - **Tier 2 (Rovo Deep Semantic Audit):** `SpecGuard Architect` + `rovo:skill` reads full excerpts of all linked docs to catch subtle architectural or business-logic contradictions and writes a `ConflictAlert` directly into the issue state via `save-issue-guardrails`.
- Any unresolved conflict displays a prominent warning banner in the Jira panel **and** instructs coding agents (both in `Agent Context` and `rovo:mcp` output) to **pause and ask a human before writing code**.

### 3.3 Shared Data Contracts (`src/shared/types.ts`)

```ts
export interface MatchedDocResult {
  pageId: string;
  title: string;
  url: string;
  docType: 'ADR' | 'BA_SPEC' | 'ARCHITECTURE' | 'SECURITY';
  lifecycleStatus: 'ACTIVE' | 'DEPRECATED' | 'SUPERSEDED' | 'DRAFT';
  supersededByPageId?: string;
  confidence: number; // 0-100
  source: 'AUTO_CQL' | 'ROVO_AUDIT' | 'MANUAL_PIN';
  rationale: string;
  mustRules: string[];
  mustNotRules: string[];
  verificationChecks: string[];
}

export interface ConflictAlert {
  severity: 'HIGH' | 'MEDIUM';
  pageIds: [string, string];
  summary: string;
  recommendation: string;
  detectedBy: 'HEURISTIC' | 'ROVO';
}
```

### 3.4 Forge-Hosted MCP Server (`rovo:mcp`) — *Bonus Prize Module*
Exposes 3 clean, JSON-Schema-validated MCP tools natively through Atlassian's managed MCP endpoint (`mcp.atlassian.com`):

| MCP Tool (`rovo:mcp`) | Action Verb | Inputs | Returns |
| --- | --- | --- | --- |
| `get-issue-guardrails` | `GET` | `issueKey: string` | Approved linked ADRs/BA specs, exact Confluence Page IDs, `MUST` / `MUST NOT` rules, lifecycle/conflict alerts, and `syncStatus`. |
| `search-architecture-specs` | `GET` | `projectKey: string`, `query: string` | Ranked Confluence ADRs/BA specs matching the project's configured spaces & labels (with Page IDs and excerpts). |
| `get-compliance-checklist` | `GET` | `issueKey: string` | Structured checklist of every `MUST`, `MUST NOT`, and unresolved conflict so the coding agent can self-verify its diff before finishing. |

### 3.5 Rovo Agent, Reusable Skill & Actions — *Bonus Prize Module*
- **`rovo:agent` (`SpecGuard Architect`):** Conversational teammate in Rovo Chat (and invocable from Jira Automation rules) that audits Jira issues against Confluence ADRs/BA specs.
- **`rovo:skill` (`adr-compliance-audit` → `SKILL.md`):** Reusable instruction & audit methodology skill packaged so *any* Rovo agent (not just ours!) can run structured ADR/BA conflict & guardrail audits.
- **Forge `action`s:**
  - `find-candidate-specs` (`GET`) — runs the Confluence CQL pre-filter for a project/topic.
  - `get-issue-spec-state` (`GET`) — retrieves the Jira issue body, current linked docs, human overrides, and heuristic findings.
  - `save-issue-guardrails` (`UPDATE`) — persists Rovo's refined `MUST`/`MUST NOT` rules, conflict alerts, and approved Page IDs into `@forge/kvs` and triggers the Native Jira Sync (never re-adding human-removed pages).

### 3.6 Native Jira Sync & Judge-Proof Zero-Config Onboarding
Whenever links change (from Background Trigger, UI Panel, or Rovo Action), `jiraSyncService.ts` syncs to Jira:
1. **Native Jira Remote Links** (`POST /rest/api/3/issue/{issueKey}/remotelink`) with deterministic `globalId` (`specguard:confluence:{pageId}`) for idempotent updates and clean deletes.
2. **`Agent Context` Custom Field** (standard Jira Multi-line Text field) containing structured Markdown guardrails.
3. **Judge-Proof Zero-Config Fallback:**
   - In `jira:projectSettingsPage`, include a **1-click "Create `Agent Context` Custom Field"** button (calls `POST /rest/api/3/field`) alongside an auto-populated field selector.
   - If a judge installs the app on a brand-new Jira site and hasn't bound a custom field yet, SpecGuard **automatically falls back to a single managed Jira comment** (updated in-place via `<!-- SPECGUARD:MANAGED:v1 -->`) so the app works immediately out of the box with zero admin friction!

### 3.7 Human-in-the-Loop UI Kit (`jira:issuePanel` & `jira:projectSettingsPage`)
- **`jira:issuePanel` (`@forge/react` UI Kit):**
  - Status header: doc count, last synced time, source indicator (`Auto-CQL` vs `Rovo Audited`), **Re-scan** button, **Add Doc** toggle.
  - Prominent `SectionMessage` banner for **Deprecated/Superseded ADRs** and **Active Conflicts**.
  - Linked spec cards: Confluence link, Doc Type lozenge (`ADR`, `BA SPEC`), Status lozenge (`ACTIVE`, `DEPRECATED`), Confidence pill, `MUST` / `MUST NOT` bullets, **Remove** (adds to `@forge/kvs` deny-list), and **Pin**.
  - Inline **Search & Add** Confluence picker scoped to project spaces/labels.
- **`jira:projectSettingsPage` (`@forge/react` UI Kit):**
  - Configure Confluence Space(s) (auto-discovered via Confluence Space API!), discovery labels (`adr, ba-spec, architecture`), `Agent Context` custom field binding + 1-click field creation, auto-sync mode, confidence threshold, and managed-comment fallback toggle.

---

## 4. The `Agent Context` Contract & Coding Agent Rule

### Markdown Written to Jira's `Agent Context` Field (or Managed Comment)

```markdown
<!-- SPECGUARD:MANAGED:v1 -->
# SpecGuard Agent Context (Mandatory Engineering Guardrails)
> **Agent Instruction:** Call SpecGuard MCP `get-issue-guardrails` (or fetch the Confluence Page IDs below via Confluence MCP) before writing code. Obey every MUST/MUST NOT rule and report the verification checklist in your final summary.

## Linked Specifications
1. **[ADR-002: Database Access via Drizzle ORM]** | Type: `ADR` | Status: `ACTIVE` | Confidence: `96%` | Confluence Page ID: `12345678`
   - **MUST:** Use Drizzle ORM repositories in `src/db/repositories/` for all SQL queries.
   - **MUST NOT:** Import Prisma Client or write raw interpolated SQL strings.
2. **[BA-004: Subscription Cancellation Audit Trail]** | Type: `BA_SPEC` | Status: `ACTIVE` | Confidence: `91%` | Confluence Page ID: `12345699`
   - **MUST:** Emit an `audit_events` record with `actorId`, `action`, and `correlationId` on every state-changing mutation.
   - **MUST NOT:** Log raw PII (email, token, card PAN) in application logs or audit metadata.

## Warnings & Conflicts
- **[SUPERSEDED]** `ADR-001: Legacy Prisma Setup` (Page ID: `12345601`) is **SUPERSEDED** by `ADR-002` (`12345678`). Do not follow `ADR-001`.
- *(No unresolved conflicts between ACTIVE documents.)*

## Self-Verification Checklist (Complete Before Finishing)
- [ ] Fetched full Confluence content for Page IDs: `12345678`, `12345699`
- [ ] All DB queries go through `src/db/repositories/` using Drizzle ORM
- [ ] Zero Prisma imports or unparameterized SQL introduced
- [ ] State-changing handler writes a non-PII `audit_events` record
```

### Companion Repo Rule (`.cursor/rules/specguard.mdc` or `CLAUDE.md`)

```markdown
## Jira & SpecGuard Workflow
When asked to implement a Jira issue (e.g., PROJ-12):
1. Call the SpecGuard MCP tool `get-issue-guardrails` for the issue key (and fetch the Jira issue via Atlassian MCP).
2. If `conflicts` contains any unresolved HIGH conflict between ACTIVE ADRs, stop and ask the user to resolve it before writing code.
3. Fetch every linked Confluence Page ID via Confluence MCP before designing or implementing.
4. After editing code, call `get-compliance-checklist` and verify every MUST/MUST NOT item against your diff, reporting pass/fail results.
```

---

## 5. Forge Architecture, `manifest.yml` Blueprint & Storage Schema

### Project Structure

```text
specguard/
├── manifest.yml
├── package.json
├── tsconfig.json
└── src/
    ├── shared/
    │   ├── types.ts                    # Shared TS interfaces (MatchedDoc, ConflictAlert, Settings)
    │   └── formatting.ts               # Deterministic Markdown builder for Agent Context
    ├── backend/
    │   ├── index.ts                    # Exports resolvers, triggers, Rovo actions & MCP handlers
    │   ├── triggers/
    │   │   └── issueTrigger.ts         # created/updated triggers (with sourceHash loop guard)
    │   ├── resolvers/
    │   │   ├── panelResolver.ts        # Issue panel CRUD, manual search, re-scan
    │   │   └── settingsResolver.ts     # Project settings, space discovery, 1-click field setup
    │   ├── rovo/
    │   │   ├── actions.ts              # Shared Forge actions for Rovo Agent + rovo:mcp tools
    │   │   ├── agentPrompt.txt         # System instructions for SpecGuard Architect Rovo agent
    │   │   └── skills/
    │   │       └── adr-compliance-audit/
    │   │           └── SKILL.md        # Reusable Rovo Skill for ADR/BA guardrail auditing
    │   └── services/
    │       ├── confluenceService.ts    # CQL pre-filter + clean HTML/ADF text & section parser
    │       ├── scoringService.ts       # Deterministic BM25/keyword relevance + lifecycle/rule parser
    │       ├── conflictService.ts      # Heuristic cross-doc & supersede conflict detector
    │       ├── jiraSyncService.ts      # Remote Links + Agent Context field / managed comment fallback
    │       └── kvsService.ts           # Project settings, human override memory, sourceHash guard
    └── frontend/
        ├── issue-panel/
        │   └── index.tsx               # Forge UI Kit issue panel (@forge/react)
        └── project-settings/
            └── index.tsx               # Forge UI Kit project settings (@forge/react)
```

### `manifest.yml` Blueprint (Zero `@forge/llm`, Native `rovo:mcp` + `rovo:agent` + `rovo:skill`)

```yaml
app:
  runtime:
    name: nodejs22.x
  rovo:
    description: Links Confluence ADRs & BA specs to Jira issues, detects conflicts, and exposes structured coding-agent guardrails via Rovo and MCP.
    categories:
      - Developer Tools
      - Productivity

modules:
  jira:issuePanel:
    - key: specguard-issue-panel
      resource: issue-panel-ui
      render: native
      resolver:
        function: panel-resolver
      title: SpecGuard — Agent Specs & ADRs
      icon: https://developer.atlassian.com/platform/forge/images/icons/issue-panel-icon.svg

  jira:projectSettingsPage:
    - key: specguard-project-settings
      resource: project-settings-ui
      render: native
      resolver:
        function: settings-resolver
      title: SpecGuard Settings

  trigger:
    - key: specguard-issue-trigger
      function: issue-trigger-fn
      events:
        - avi:jira:created:issue
        - avi:jira:updated:issue

  rovo:agent:
    - key: specguard-rovo-agent
      name: SpecGuard Architect
      description: Audits Jira tickets against Confluence ADRs & BA specs, detects subtle conflicts, and syncs MUST/MUST NOT guardrails for coding agents.
      prompt: resource:rovo-prompt
      conversationStarters:
        - Audit this Jira issue for applicable ADRs and BA specs
        - Check if any linked ADRs are deprecated or conflicting
        - Extract MUST/MUST NOT guardrails and sync Agent Context
      actions:
        - find-candidate-specs
        - get-issue-spec-state
        - save-issue-guardrails
      skills:
        - adr-compliance-audit

  rovo:skill:
    - key: adr-compliance-audit
      name: ADR & BA Spec Compliance Audit
      description: Reusable methodology for matching Jira work items to Confluence ADRs/BA specs, identifying deprecated or contradicting decisions, and producing MUST/MUST NOT verification checklists.
      filename: skills/adr-compliance-audit/SKILL.md

  rovo:mcp:
    - key: specguard-mcp-server
      tools:
        - action: mcp-get-issue-guardrails
          actionVerb: GET
          name: Get Issue Guardrails
          description: Returns approved linked Confluence ADRs/BA specs, Page IDs, MUST/MUST NOT rules, and conflict alerts for a Jira issue.
          schema: issue-key-schema
        - action: mcp-search-specs
          actionVerb: GET
          name: Search Architecture Specs
          description: Searches configured Confluence spaces and ADR/BA labels for relevant specification pages.
          schema: search-specs-schema
        - action: mcp-get-checklist
          actionVerb: GET
          name: Get Compliance Checklist
          description: Returns the MUST/MUST NOT verification checklist and active conflicts for a Jira issue so coding agents can self-verify diffs.
          schema: issue-key-schema

  action:
    - key: find-candidate-specs
      name: Find Candidate Specs
      function: rovo-find-specs
      actionVerb: GET
      description: Runs the configured Confluence CQL pre-filter to retrieve candidate ADR and BA spec pages.
    - key: get-issue-spec-state
      name: Get Issue Spec State
      function: rovo-get-state
      actionVerb: GET
      description: Retrieves the Jira issue details, currently linked docs, and human overrides.
    - key: save-issue-guardrails
      name: Save Issue Guardrails
      function: rovo-save-guardrails
      actionVerb: UPDATE
      description: Saves Rovo-audited specs, MUST/MUST NOT rules, and conflicts, then syncs Remote Links and Agent Context on Jira.
    - key: mcp-get-issue-guardrails
      function: mcp-get-guardrails-fn
      schemas:
        - key: issue-key-schema
          inputSchema:
            type: object
            properties:
              issueKey:
                type: string
                description: Jira issue key (e.g. PROJ-12)
            required:
              - issueKey
            additionalProperties: false
    - key: mcp-search-specs
      function: mcp-search-specs-fn
      schemas:
        - key: search-specs-schema
          inputSchema:
            type: object
            properties:
              projectKey:
                type: string
                description: Jira project key (e.g. PROJ)
              query:
                type: string
                description: Technical keywords or feature description
            required:
              - projectKey
              - query
            additionalProperties: false
    - key: mcp-get-checklist
      function: mcp-get-checklist-fn
      schemas:
        - key: issue-key-schema
          inputSchema:
            type: object
            properties:
              issueKey:
                type: string
                description: Jira issue key (e.g. PROJ-12)
            required:
              - issueKey
            additionalProperties: false

  function:
    - key: panel-resolver
      handler: backend/index.panelHandler
    - key: settings-resolver
      handler: backend/index.settingsHandler
    - key: issue-trigger-fn
      handler: backend/index.issueTriggerHandler
    - key: rovo-find-specs
      handler: backend/index.rovoFindSpecs
    - key: rovo-get-state
      handler: backend/index.rovoGetState
    - key: rovo-save-guardrails
      handler: backend/index.rovoSaveGuardrails
    - key: mcp-get-guardrails-fn
      handler: backend/index.mcpGetGuardrails
    - key: mcp-search-specs-fn
      handler: backend/index.mcpSearchSpecs
    - key: mcp-get-checklist-fn
      handler: backend/index.mcpGetChecklist

resources:
  - key: issue-panel-ui
    path: src/frontend/issue-panel/index.tsx
  - key: project-settings-ui
    path: src/frontend/project-settings/index.tsx
  - key: rovo-prompt
    path: src/backend/rovo/agentPrompt.txt
  - key: rovo-skills
    path: src/backend/rovo

permissions:
  scopes:
    - read:jira-work
    - write:jira-work
    - manage:jira-configuration
    - read:page:confluence
    - read:content:confluence
    - read:space:confluence
    - search:confluence
    - storage:app
```

*(Run `forge lint` on Day 1 to validate exact `rovo:mcp`, `rovo:skill`, and `action` schema syntax against the installed `@forge/cli` version.)*

### `@forge/kvs` Storage Schema & Infinite Loop Guard

| Key | Value Shape | Purpose |
| --- | --- | --- |
| `settings:{projectKey}` | `{ spaces: string[], labels: string[], agentContextFieldId?: string, autoSync: boolean, minConfidence: number, commentFallback: boolean }` | Per-project discovery, field binding & fallback behavior |
| `issue:{issueKey}:state` | `{ docs: MatchedDocResult[], conflicts: ConflictAlert[], pinnedPageIds: string[], removedPageIds: string[], sourceHash: string, managedCommentId?: string, lastSyncedAt: string, auditLevel: 'AUTO_CQL' \| 'ROVO_AUDITED' }` | Linked docs, overrides, managed comment pointer, and trigger loop guard |

**Infinite Trigger Loop Guard:** Writing `Agent Context` or a comment on a Jira issue triggers `avi:jira:updated:issue` again. Compute `sourceHash = sha256(summary + '\n' + normalizedDescription)` and compare with `state.sourceHash` at the top of `issueTriggerHandler`—if identical, return immediately.

---

## 6. 7-Day Execution Plan (Dec 15 – Dec 22, 2026)

### Ownership Split
- **Person A — Forge Backend, Scoring Engine, Rovo & `rovo:mcp`:** `manifest.yml`, Confluence CQL pre-filter, BM25/keyword relevance + `MUST`/`MUST NOT` & lifecycle parser, conflict detector, `@forge/kvs` state & loop guard, Native Jira Sync (Remote Links + Custom Field + Comment fallback), `rovo:agent`, `rovo:skill`, and `rovo:mcp` handlers.
- **Person B — Forge UI Kit, Seed Corpus & MCP Demo:** `jira:issuePanel` UI Kit, `jira:projectSettingsPage` UI Kit (including 1-click field setup), 6–7 realistic Confluence ADRs/BA specs, demo TypeScript API repo, Atlassian Managed MCP connection in Claude Code/Cursor, YouTube demo video & Devpost submission.

### Day-by-Day Milestones

| Day | Person A (Backend, Rovo & Forge MCP) | Person B (UI Kit, Seed Docs & Demo) | Exit Criteria |
| --- | --- | --- | --- |
| **Day 1** *(Dec 15–16)* | Provision Atlassian Cloud dev site (Jira + Confluence + Rovo). Scaffold Forge TS app (`forge create`), validate `rovo:mcp` + `rovo:agent` + `rovo:skill` via `forge lint` & `forge deploy`. | Author **6 realistic Confluence seed docs** (4 active ADRs/BA specs with clear `MUST`/`MUST NOT` sections, 1 Deprecated/Superseded ADR, 1 conflicting ADR). Connect Claude Code/Cursor to `mcp.atlassian.com`. | Hello-world app deployed with `rovo:mcp` + `rovo:agent` verified; seed docs live in Confluence. |
| **Day 2** *(Dec 17)* | Build `confluenceService.ts` (CQL pre-filter + clean section extraction), `scoringService.ts` (BM25 scoring + deterministic `MUST`/`MUST NOT` + lifecycle parser), and `conflictService.ts`. | Build `jira:issuePanel` UI Kit (doc cards, badges, conflict `SectionMessage`, Remove/Add/Re-scan) and `jira:projectSettingsPage` UI Kit (space picker, labels, 1-click custom field button). | CQL + deterministic scorer accurately ranks seed docs & parses rules; UI Kit screens render in Jira. |
| **Day 3** *(Dec 18)* | Build `kvsService.ts` (settings, human override memory, `sourceHash` loop guard), `panelResolver.ts`, `settingsResolver.ts`, and `issueTrigger.ts` (`created` & `updated`). | Wire UI Kit panel & settings to live backend resolvers. Build the small demo TypeScript repo (e.g., Fastify/Express subscription API) with Drizzle repo stubs. | Creating a ticket auto-links docs in <2s; Remove/Pin overrides persist cleanly across re-scans. |
| **Day 4** *(Dec 19)* | Build `jiraSyncService.ts` (Remote Links + `Agent Context` field + managed comment fallback). Implement `rovo:agent`, `adr-compliance-audit/SKILL.md`, Forge `action`s, and the 3 `rovo:mcp` tools. | Add `.cursor/rules/specguard.mdc` / `CLAUDE.md` to demo repo. Test Claude Code / Cursor calling **SpecGuard's `rovo:mcp` tools** (`get-issue-guardrails`, `get-compliance-checklist`) + Confluence MCP live! | Full E2E flow works: Auto-link → UI override → Rovo deep audit → Forge MCP server → Coding agent! |
| **Day 5** *(Dec 20)* | **Judge-Readiness & Edge-Case Testing:** Test fresh-project zero-config install (no custom field yet → managed comment fallback + 1-click setup), large Confluence pages, empty descriptions, loop guard. Enable **Start sharing your app** link. | Run full **"Before vs. After"** rehearsal with Claude Code / Cursor + Rovo Chat audit. Verify coding agent catches conflicts and passes every `MUST`/`MUST NOT` rule reproducibly. | Installation link works on a clean project; Before/After + Rovo + MCP demo passes 3× cleanly. |
| **Day 6** *(Dec 21)* | Deploy `production` environment (`forge deploy -e production`), verify shared installation link on production, clean up README + judge setup guide. | Polish UI Kit loading/empty/error states. Record, edit, and upload **public YouTube demo video (< 5 min)** hitting all 5 judging criteria + both bonus prizes. | Production app & installation link live; YouTube video live and verified. |
| **Day 7** *(Dec 22)* | Final QA on Devpost form, verify installation link, category (`Apps for Software Teams`), and both bonus prizes (`Best Agents - Rovo` & `Best app with Atlassian MCP`). | Polish Devpost write-up, screenshots, and architecture diagram. **Submit before Dec 22, 11:00 PM GMT+3 (12:00 PM PST).** | Submitted with comfortable buffer! |

### Scope Cutlines (Hackathon Safety Net)
- **P0 (Must Ship):** CQL pre-filter + deterministic scoring/rule parser → `jira:issuePanel` (Remove / Add / Re-scan) → `@forge/kvs` override memory → Native Remote Links + `Agent Context` (with comment fallback) → **`rovo:mcp` server** → **`rovo:agent` + `rovo:skill` + `action`** → Before/After coding-agent demo.
- **P1 (Polish & Judges' Delight):** 1-click `Agent Context` custom field creation in `jira:projectSettingsPage`, Jira Automation → Rovo Agent recipe, rich conflict resolution UX.
- **Cut-First If Behind Schedule on Day 5:** Auto-populated Confluence space dropdown (use comma-separated space keys in settings) or Jira Automation rule video clip (show Rovo Chat audit directly).

---

## 7. Demo Storyboard (< 5 Minutes, Optimized for Judging Rubric)

**Judging Rubric Alignment:** Technological Implementation (20%) · Design (20%) · Potential Impact (20%) · Innovation (20%) · Presentation (20%).

**Demo Ticket:** **`PROJ-12: Add webhook endpoint to process subscription cancellation events`**

**Seeded Confluence Docs (`ENG` space):**
- `ADR-001` *(labels: `adr`, `deprecated`)* — Legacy Prisma ORM Usage *(Superseded by ADR-002)*
- `ADR-002` *(label: `adr`)* — Database Access Must Use Drizzle ORM Repositories
- `ADR-003` *(label: `adr`)* — Webhook Endpoints Must Enforce HMAC Signatures & Idempotency Keys
- `BA-004` *(label: `ba-spec`)* — Subscription Cancellation Must Emit Non-PII Audit Trail & Grace-Period Flag
- `ADR-005` *(label: `adr`)* — API Errors Must Follow RFC 7807 Problem Details
- `ADR-006` *(label: `adr`)* — *(Conflict demo)* Public Endpoints Must Use GraphQL Only *(conflicts with REST webhook in ADR-003)*

**Video Flow (~4m 30s total):**
1. **0:00–0:45 — The Pain ("Before"):** Show `PROJ-12` without SpecGuard. Ask Claude Code/Cursor *"Implement PROJ-12"*. It writes plausible code that silently violates 3 team decisions (uses raw SQL/Prisma, omits webhook HMAC/idempotency, skips BA non-PII audit event).
2. **0:45–1:45 — Instant Auto-Link & Human-in-the-Loop UI:** Show **Project Settings** (spaces, labels, 1-click `Agent Context` setup). Create `PROJ-12` → SpecGuard's zero-cost CQL + scoring engine immediately links relevant ADRs/BA specs in the **UI Kit Issue Panel**, flags **`ADR-001` as Superseded**, surfaces `MUST`/`MUST NOT` rules, and lets the engineer remove a false positive with one click. Show synced **Remote Links** and **`Agent Context`**.
3. **1:45–2:40 — Rovo Agent & Reusable Skill *(Bonus Prize #1)*:** Open **SpecGuard Architect** in Rovo Chat and run *"Audit PROJ-12 for subtle conflicts and refine agent guardrails."* Watch Rovo apply the reusable **`adr-compliance-audit` `rovo:skill`**, catch the subtle REST-vs-GraphQL conflict between `ADR-003` and `ADR-006`, and save the refined guardrails back to Jira.
4. **2:40–4:05 — Forge-Hosted MCP Server & "After" Payoff *(Bonus Prize #2)*:** Ask Claude Code/Cursor *"Implement PROJ-12"*. Show it calling **SpecGuard's own `rovo:mcp` tools** (`get-issue-guardrails`, `get-compliance-checklist`) directly on `mcp.atlassian.com` + fetching Confluence Page IDs, pausing on the flagged conflict or obeying the resolved decision, writing 100% compliant code, and printing a passing **Self-Verification Checklist**.
5. **4:05–4:30 — Architecture & Impact Close:** Show the architecture diagram emphasizing **100% Runs on Atlassian**, **zero external API keys / $0 LLM overhead**, **Rovo Agent + Skill**, and **Forge-hosted `rovo:mcp` Server**.

---

## 8. Key Risks & Mitigations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| **Infinite `issue:updated` trigger loop** when writing `Agent Context` / comment back to Jira | High | Hash `(summary + description)` in `@forge/kvs`; immediately exit if unchanged. |
| **`rovo:mcp` or `rovo:skill` manifest schema nuances** on latest Forge CLI | High | Validate exact schema with `forge lint` + `forge deploy` on **Day 1** before writing full handlers. |
| **Judge installs app on a brand-new site without `Agent Context` field** | High (40% Tech + Design) | Provide 1-click field creation in Project Settings **and** automatic managed-comment + Remote Links + `rovo:mcp` fallback so it works on first install with zero setup. |
| **Deterministic rule parser misses prose-heavy ADRs** | Medium | Extract bullet/keyword rules automatically on create, and pair with **Rovo Agent (`SpecGuard Architect`)** to extract/refine nuanced `MUST`/`MUST NOT` rules from unstructured prose. |
| **Large Confluence spaces (>100 labeled pages)** slowing background trigger | Medium | Use CQL `ORDER BY lastmodified DESC` with `limit=25` + keyword pre-filter in CQL when a space grows large. |
