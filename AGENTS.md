# SpecGuard — Agentic SDLC Guardrails (`AGENTS.md`)

Read [ARCHITECTURE.md](./ARCHITECTURE.md), [BUSINESS_ANALYSIS.md](./BUSINESS_ANALYSIS.md), [PROJECT_OUTLINE.md](./PROJECT_OUTLINE.md), and [README.md](./README.md) before making architectural or behavioral changes.

---

## Project Overview

**SpecGuard** is a 100% TypeScript, 100% **Runs on Atlassian** Forge app (`nodejs22.x`) built for **Codegeist 2026** (*Apps for Software Teams*, targeting **Best Agents — Rovo/Assignable agents** and **Best app with Atlassian MCP**).

It connects **Confluence** ADRs, RFCs, PRDs, BA specs, and Security Policies to **Jira** tickets, visualizes cross-project **dependencies & blast radius**, detects conflicts and spec drift via **Atlassian Rovo**, and closes the governance loop with AI coding agents via a **Forge-hosted MCP Server (`rovo:mcp`)**.

---

## Repository Structure

```text
├── AGENTS.md                                     # Agentic SDLC guardrails, structure & specs summary
├── CLAUDE.md                                     # Claude Code entrypoint referencing AGENTS.md
├── ARCHITECTURE.md                               # Technical architecture, Mermaid flows, data contracts
├── BUSINESS_ANALYSIS.md                          # Functional (FR-01–FR-12) & NFR (NFR-01–NFR-07) specs
├── PROJECT_OUTLINE.md                            # Codegeist 2026 scope, ownership & demo storyboard
├── README.md                                     # Project overview, capabilities & build/deploy guide
├── package.json                                  # Root scripts (check:policy, typecheck, test, build:hub, check)
├── scripts/
│   ├── check-policy.mjs                          # CI policy gate (NFR-01 / NFR-04 & required docs check)
│   └── run-if-present.mjs                        # Workspace script runner helper
├── forge-app/
│   ├── manifest.yml                              # Forge modules, triggers, Rovo agent/skill/MCP, scopes
│   ├── package.json                              # Forge app deps (@forge/api, @forge/bridge, @forge/kvs, @forge/react, @forge/resolver)
│   ├── tsconfig.json
│   ├── vitest.config.ts
│   ├── src/
│   │   ├── shared/
│   │   │   ├── types.ts                          # Canonical TypeScript data models & RPC/MCP contracts
│   │   │   ├── constants.ts                      # Default labels, team presets, MCP URLs, markers, thresholds
│   │   │   ├── rules.ts                          # Rule key helpers & effective active/waived rule selectors
│   │   │   ├── formatting.ts                     # Deterministic Markdown & ADF builders for Agent Context
│   │   │   ├── governanceReport.ts               # Executive governance report formatter
│   │   │   └── __tests__/formatting.test.ts
│   │   ├── backend/
│   │   │   ├── index.ts                          # Forge manifest handler exports
│   │   │   ├── triggers/
│   │   │   │   ├── issueTrigger.ts               # avi:jira:created:issue & avi:jira:updated:issue + sourceHash guard
│   │   │   │   └── confluenceTrigger.ts          # avi:confluence:updated:page (proactive Spec Drift detection)
│   │   │   ├── resolvers/
│   │   │   │   ├── panelResolver.ts              # @forge/resolver for jira:issuePanel
│   │   │   │   ├── settingsResolver.ts           # @forge/resolver for jira:projectSettingsPage
│   │   │   │   ├── hubResolver.ts                # @forge/resolver for jira:globalPage & jira:projectPage
│   │   │   │   └── macroResolver.ts              # @forge/resolver for Confluence macro
│   │   │   ├── rovo/
│   │   │   │   ├── actions.ts                    # Rovo Agent actions + rovo:mcp tool handlers
│   │   │   │   ├── agentPrompt.txt               # SpecGuard Architect system prompt
│   │   │   │   ├── skills/adr-compliance-audit/SKILL.md  # Reusable rovo:skill specification
│   │   │   │   └── __tests__/actions.test.ts
│   │   │   └── services/                         # Single shared business-logic core
│   │   │       ├── specOrchestrator.ts           # End-to-end issue scan, waivers, rules & compliance orchestration
│   │   │       ├── confluenceService.ts          # Space/label CQL pre-filter, v2 page reads & HTML normalizer
│   │   │       ├── scoringService.ts             # BM25 scorer (0–100), doc-type, lifecycle & MUST/MUST NOT parser
│   │   │       ├── conflictService.ts            # Superseded-doc & polarity contradiction detector
│   │   │       ├── mergeService.ts               # Override precedence merge & SHA-256 sourceHash
│   │   │       ├── hubService.ts                 # Dependency map, blast radius, triage & audit aggregator
│   │   │       ├── jiraApiService.ts             # Typed Jira REST v3 client (issues, fields, links, comments)
│   │   │       ├── jiraSyncService.ts            # Idempotent Remote Links + Agent Context field / comment sync
│   │   │       ├── kvsService.ts                 # Typed @forge/kvs CRUD & prefix queries
│   │   │       ├── demoSeedData.ts               # 1-click demo Confluence specs & Jira ticket seeders
│   │   │       └── __tests__/                    # Unit tests (conflict, confluence, demoSeedData, hub, merge, scoring)
│   │   └── frontend/                             # Native Forge UI Kit (@forge/react)
│   │       ├── issue-panel/
│   │       │   ├── index.tsx                     # jira:issuePanel root
│   │       │   └── components/                   # AddSpecPicker, AlertBanner, ComplianceReportCard, CustomRulesSection, McpSetupModal, SpecCard
│   │       ├── project-settings/index.tsx        # jira:projectSettingsPage (presets, spaces, 1-click field & demo setup)
│   │       ├── confluence-macro/index.tsx        # Confluence Live Status macro
│   │       └── utils/                            # formatError.ts, invokeRpc.ts
│   └── static/architect-hub/                     # Custom UI (Vite + React + TS, Atlassian --ds-* tokens)
│       ├── src/App.tsx
│       ├── src/components/DependencyMap.tsx
│       ├── src/main.tsx
│       ├── src/styles.css
│       └── dist/                                 # Bundled output referenced by manifest.yml
├── seed-docs/                                    # Reference ADR & BA Confluence seed specs (ADR-001..006, BA-004)
└── demo-api/                                     # Sample TypeScript API for Before-vs-After coding-agent demos
    ├── src/server.ts
    ├── src/db/repositories/{auditRepo,subscriptionRepo}.ts
    ├── CLAUDE.md, GEMINI.md, .cursor/rules/specguard.mdc
    └── SAMPLE_TICKET.md
```

---

## Architecture & Runtime Layers

1. **Layer 1 — Zero-Cost Deterministic Engine (`$0` external LLM cost, zero egress):**
   - `issueTrigger.ts` (`avi:jira:created:issue`, `avi:jira:updated:issue`) runs space/label-scoped CQL (`limit = 25`), BM25 relevance scoring (`0–100`, default `minConfidence: 45`), doc-type classification (`ADR`, `BA_SPEC`, `ARCHITECTURE`, `SECURITY`), lifecycle detection (`ACTIVE`, `DEPRECATED`, `SUPERSEDED`, `DRAFT`), `MUST` / `MUST NOT` rule extraction, heuristic conflict detection, override-safe merge, and dual-channel Jira sync.
   - `confluenceTrigger.ts` (`avi:confluence:updated:page`) proactively flags `latestPageVersion` **Spec Drift** and computes `SpecDriftRuleDiff` (`addedMust`/`removedMust`/`addedMustNot`/`removedMustNot`) on affected Jira tickets in `@forge/kvs`.
2. **Layer 2 — Atlassian Rovo AI (`rovo:agent` + `rovo:skill` + `action`):**
   - **SpecGuard Architect** (`specguard-rovo-agent`) uses the reusable `adr-compliance-audit` skill (`SKILL.md`) and 3 Forge actions (`find-candidate-specs`, `get-issue-spec-state`, `save-issue-guardrails`) to run deep semantic audits and detect subtle cross-document contradictions.
3. **Layer 3 — Coding Agent Bridge (`rovo:mcp`) & Dual-Channel Jira Sync:**
   - **Forge MCP Server (`specguard-mcp-server`)** exposes 4 tools on `mcp.atlassian.com`:
     - `mcp-get-issue-guardrails` (includes active specs, waivers, conflicts, `staleSpecs` with `driftDiff`, `shippedDriftDetected` / `complianceReportOutdated` flags, and token-compression telemetry)
     - `mcp-search-specs`
     - `mcp-get-checklist`
     - `mcp-submit-compliance-report` (persists `PASS`/`FAIL`/`WAIVED` file-path evidence and `verifiedSpecVersions` to Jira & Architect Hub)
   - **Zero Private-Storage Trap & JQL Indexing:** Every update also syncs native **Jira Remote Links** (`globalId: specguard:confluence:{pageId}`), a structured `Agent Context` custom field (falling back to a single in-place managed Jira comment marked `Managed by SpecGuard` / `<!-- SPECGUARD:MANAGED:v1 -->`), and the `specguard` Jira Issue Property (`jira:entityProperty`: `specguardStatus`, `specguardConflicts`, `specguardDrift`, `specguardExpiredWaivers`, `specguardVerified`, `specguardWaiverExpiry`).
4. **Active Enforcement & UI Surfaces:**
   - `jira:workflowValidator` (`specguard-compliance-gate`, `backend/validator.runComplianceGate`, `company-managed` + `team-managed`) — blocks transitions when unresolved `HIGH` conflicts, expired waivers, or unverified/outdated active rules exist.
   - `jira:issuePanel` (UI Kit) — linked specs, conflict/drift/shipped-drift/expired-waiver banners (with rule-level diff & 1-click remediation ticket creation), per-rule auditable waivers (with optional 14-day expiry & Tech Debt follow-up ticket), custom ticket rules, MCP setup modal, Rovo Audit & Re-scan.
   - `jira:projectSettingsPage` (UI Kit) — space/label config, team terminology presets, 1-click `Agent Context` field creation, 1-click Full Demo Setup.
   - `jira:globalPage` & `jira:projectPage` (`static/architect-hub`, Custom UI with `--ds-*` tokens) — SVG Dependency Map, Spec Blast Radius (with requirement diffs & 1-click Supersede Migration), Conflict / Shipped Drift / Expired Waiver / Uncovered High-Risk Triage Queues, Ticket Governance, Most-Waived Rule Hotspots, Audit & Waivers Log, and governance report export.
   - `macro` (`specguard-live-status`, UI Kit) — Confluence Live Status Macro showing governed Jira tickets (`COMPLIANT`, `DRIFT`, `SHIPPED DRIFT`, `CONFLICT`) and 1-click Supersede Migration.
5. **Strict One-Way Dependency Rule & Execution Context:**
   - `frontend/*` → *(Forge Bridge `invoke`)* → `resolvers/*` → `services/*` → `shared/*`
   - `triggers/*` & `rovo/*` → `services/*` → `shared/*`
   - Services must **never** import from `resolvers/`, `triggers/`, `rovo/`, or `frontend/`.
   - Use `api.asApp()` for background triggers and `@forge/kvs`; use `api.asUser()` for interactive user/Rovo/MCP Confluence reads where supported.

---

## Core Data Contracts & `@forge/kvs` Schema

- **KVS Keys** (`forge-app/src/backend/services/kvsService.ts`):
  - `settings:${projectKey}` → `ProjectSettings`
  - `issue:${issueKey}:state` → `IssueSpecState`
- **Canonical Types** (`forge-app/src/shared/types.ts`):
  - `ProjectSettings`, `IssueSpecState`, `MatchedDocResult`, `ConflictAlert`, `RuleWaiverRecord`, `CustomTicketRule`, `ComplianceReport`, `McpGuardrailsResponse` (with `McpTokenTelemetry`), `HubOverviewResponse`, `ConfluenceMacroResponse`.
- **Default Discovery Labels** (`forge-app/src/shared/constants.ts`):
  - `["adr", "rfc", "prd", "ba-spec", "architecture", "design-doc", "security-policy"]` (with Team Presets: *All Engineering & Product*, *Software Engineering*, *Product & BA*, *Security & Compliance*).
- **Override Precedence** (`mergeService.ts`):
  - `MANUAL_PIN` > `removedPageIds` > `ROVO_AUDIT` > `AUTO_CQL`.

---

## Specifications Summary (`BUSINESS_ANALYSIS.md`)

### Functional Requirements (All `P0`)

| ID | Capability | Summary |
| --- | --- | --- |
| **FR-01** | Project Config & Zero-Config Onboarding | Out-of-box defaults, `jira:projectSettingsPage` persistence, presets, 1-click field & demo setup. |
| **FR-02** | Confluence CQL Pre-Filter | Space/label-scoped CQL (`limit <= 25`) + HTML/macro normalization into clean plain text. |
| **FR-03** | Auto Analysis & Rule Extraction | `created`/`updated` triggers score specs (`0–100` BM25) and extract `MUST`/`MUST NOT` & checklists. |
| **FR-04** | Lifecycle & Conflict Detection | Flags `DEPRECATED`/`SUPERSEDED` specs and heuristic/Rovo cross-doc contradictions (`ConflictAlert`). |
| **FR-05** | Issue Panel & Override Memory | Human-in-the-loop Remove (`removedPageIds[]`), Search & Pin (`pinnedPageIds[]`), waivers & custom rules. |
| **FR-06** | Native Jira MCP-Readable Sync | Idempotent Remote Links (`globalId`) + `Agent Context` custom field / single managed comment fallback. |
| **FR-07** | Rovo Agent, Skill & Actions | `SpecGuard Architect` (`rovo:agent`), `adr-compliance-audit` (`rovo:skill`), and 3 Forge `action`s. |
| **FR-08** | Forge-Hosted MCP Server (`rovo:mcp`) | 4 MCP tools on `mcp.atlassian.com` returning guardrails, telemetry, checklists & compliance reports. |
| **FR-09** | End-to-End Agent Enforcement | Measurable Before-vs-After compliance + blocking on unresolved `HIGH` conflicts. |
| **FR-10** | Codegeist 2026 Deliverables | Production deploy, shared install link, public YouTube video (< 5 min), Devpost submission. |
| **FR-11** | SpecGuard Architect Hub | `globalPage` & `projectPage` with Compliance Ring, SVG Dependency Map, Blast Radius, Governance & Audits. |
| **FR-12** | Live Status Macro & Proactive Drift | Confluence `macro` listing governed tickets + `avi:confluence:updated:page` drift flagging. |

### Non-Functional Requirements

| ID | Category | Target |
| --- | --- | --- |
| **NFR-01** | Cost & Zero Egress | Zero external API keys, zero `permissions.external.fetch`, zero `@forge/llm`. |
| **NFR-02** | Performance | Background auto-link `< 5s` (≤ 25 pages); `jira:issuePanel` load `< 2s`. |
| **NFR-03** | Loop Safety & Idempotency | `sourceHash` prevents update loops; zero duplicate Remote Links or managed comments. |
| **NFR-04** | Security & Privacy | Least-privilege scopes; interactive reads respect permissions; no secrets/PII logged. |
| **NFR-05** | Reliability & Fallback | Graceful handling of missing custom field, empty description, 0 docs, or malformed pages. |
| **NFR-06** | UX & Design Quality | Native Forge UI Kit + `--ds-*` Custom UI; loading, empty, and error states on all async actions. |
| **NFR-07** | Storage Hygiene | Every `@forge/kvs` entry strictly `< 50 KB` (never store raw Confluence HTML bodies). |

---

## Hard Constraints (Enforced by CI Policy Gate)
1. **Zero `@forge/llm` usage:** Do **not** declare a `llm:` module in `manifest.yml` or install/import `@forge/llm` (Codegeist 2026 provides no Forge LLM credits).
2. **Zero external API keys / zero external egress:** Do **not** add `permissions.external.fetch` in `manifest.yml` or install external LLM SDKs (`openai`, `@anthropic-ai/sdk`, `@google/genai`, `@google/generative-ai`). All AI reasoning runs natively through Atlassian Rovo (`rovo:agent`, `rovo:skill`, `action`).
3. **Single shared service core:** Keep all business logic inside `forge-app/src/backend/services/`. Triggers, UI Kit resolvers, Rovo actions, and `rovo:mcp` handlers must stay thin wrappers calling services.
4. **KVS hygiene (`NFR-07`):** Never store raw Confluence HTML/body text inside `@forge/kvs`. Persist only structured metadata, rules, overrides, and `sourceHash`.
5. **Loop safety (`NFR-03`):** Every `avi:jira:updated:issue` handler must short-circuit when `sourceHash` (`summary + description + labels`) is unchanged.
6. **Human overrides win (`FR-05`):** Auto-scans and Rovo actions must never re-add a `pageId` present in `removedPageIds[]`.

---

## Team Ownership Lanes (Avoid Merge Conflicts)
- **Person A (Backend, Rovo & Forge MCP):** `forge-app/manifest.yml`, `forge-app/src/backend/**`
- **Person B (UI Kit, Seed Docs & Demo):** `forge-app/src/frontend/**`, `forge-app/static/architect-hub/**`, `seed-docs/**`, `demo-api/**`
- **Shared Contract:** Coordinate before changing `forge-app/src/shared/types.ts`.

---

## Development Commands & Definition of Done (Every Task / PR)
1. Build Architect Hub UI (if modified): `npm run build:hub` from the repository root.
2. Run `npm run check` from the repository root and confirm **all gates pass** (policy gate, TypeScript typecheck, and Vitest unit tests).
3. Before deploying to Forge, run `forge lint` inside `forge-app/`.
4. Reference the `FR-XX` / `NFR-XX` requirement IDs from `BUSINESS_ANALYSIS.md` satisfied by your change.
