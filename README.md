# SpecGuard — Codegeist 2026

> **Build with context. Ship with confidence.**
> A 100% **Runs on Atlassian** Forge app (zero external API keys, zero external fetch egress, zero `@forge/llm` billing) that connects **Confluence** ADRs, RFCs, PRDs, BA specs, and Security Policies to **Jira** tickets, visualizes cross-project **dependencies & blast radius**, detects conflicts and spec drift via **Atlassian Rovo**, and closes the governance loop with AI coding agents via a **Forge-hosted MCP Server (`rovo:mcp`)**.

**Codegeist 2026 Targets:**
- **Main Category:** Apps for Software Teams
- **Bonus Prizes:** Best Agents (*Rovo / Assignable agents*) · Best app with Atlassian MCP

---

## Why SpecGuard?

Engineering teams document critical guardrails (ADRs, RFCs, PRDs, security mandates) in **Confluence**, while daily implementation happens in **Jira** and AI coding agents (**Cursor**, **Claude Code**, **Gemini CLI**). Without SpecGuard, coding agents miss institutional decisions—importing banned libraries, skipping idempotency/HMAC checks, or guessing when two specs contradict each other.

SpecGuard solves this without leaving Atlassian:
1. **Confluence stays the single source of truth.**
2. **Jira enforces & visualizes guardrails** per ticket and across the whole project.
3. **External coding agents & Rovo consume structured rules via MCP** and submit compliance evidence back to Jira.

---

## Implemented Features

### 1. Zero-Cost Deterministic Spec Engine & Lifecycle Triggers (`avi:jira:created:issue`, `avi:jira:updated:issue`, `avi:confluence:updated:page`)
- **Confluence CQL Pre-Filter & HTML Normalizer:** Space- and label-scoped CQL (`limit <= 25`) with Confluence storage HTML/macro normalization into clean structured plain text.
- **Deterministic BM25 Relevance Scoring:** Ranks candidate specs (`0–100` confidence, configurable `minConfidence`, default `45`) at **$0** external LLM cost.
- **Doc-Type, Lifecycle & Rule Extraction:** Classifies `ADR`, `BA_SPEC`, `ARCHITECTURE`, and `SECURITY` docs; detects `ACTIVE`, `DEPRECATED`, `SUPERSEDED` (with replacement reference), and `DRAFT` statuses; and extracts `MUST` / `MUST NOT` rules + verification checklists.
- **Heuristic Contradiction Detector:** Detects cross-document polarity contradictions (`MUST` vs `MUST NOT` on shared technical/domain terms), highlights exact conflicting rules, and clears conflicts when a conflicting rule is waived or resolved.
- **Loop-Safe `sourceHash` & Workflow Status Tracking:** Short-circuits `avi:jira:updated:issue` when `summary + description + labels` are unchanged while still syncing Jira workflow status transitions (`To Do` / `In Progress` / `Done`) into `@forge/kvs`.
- **Proactive Confluence Drift & Rule-Diff Engine:** Editing a Confluence spec page triggers `avi:confluence:updated:page`, computes exact `MUST` / `MUST NOT` rule diffs (`addedMust`, `removedMust`, `addedMustNot`, `removedMustNot`), and flags `latestPageVersion` drift across governed Jira tickets.

### 2. Jira Issue Panel (`jira:issuePanel` — Native Forge UI Kit)
- **Linked Spec Cards & Workflow Status:** Shows clickable Confluence links, doc-type, lifecycle, confidence %, page version, and audit-source (`Auto-CQL` vs `Rovo Audited`) lozenges alongside the ticket's Jira workflow status badge.
- **Conflict & Outdated Warnings:** Highlights conflicting rules in red with **Mark Resolved**, and surfaces `DEPRECATED` / `SUPERSEDED` banners with **1-click Dismiss Outdated Spec(s)**.
- **Spec Drift & Shipped Feature Drift Alerts:**
  - Displays an amber **Spec Drift Detected** (`v1 → v2`) banner with `+ Added` / `- Removed` rule diffs.
  - Escalates to a red **Shipped Feature Drift Detected** alert when the ticket is already `Done` or `PASSED` agent verification, listing previously verified code files, marking the compliance card `OUTDATED (SPEC CHANGED)`, and offering **1-click Create Remediation Ticket**.
- **Auditable Per-Rule Waivers:** Unchecking a rule requires a **Waiver Reason** and logs the Jira user (`accountId` + `displayName`), timestamp, and reason, with optional **14-day Waiver Expiry** and **Auto-create Tech Debt Follow-up Ticket** (`Relates` link). Expired waivers surface an error banner and block transitions.
- **Ticket-Specific Custom Guardrails (`+ Rule`):** Add, toggle, and delete custom `MUST` / `MUST NOT` rules scoped to the ticket.
- **Persistent Human Override Memory:** Removed (`removedPageIds`), live-searched & pinned (`pinnedPageIds`), and resolved-conflict decisions persist across future auto-scans and Rovo audits.
- **Agent Verification Card:** Displays coding-agent `PASS` / `FAIL` / `WAIVED` file-path evidence and outdated-spec status.
- **MCP Setup Modal & Quick Actions:** Copy-paste setup configs for Cursor, Claude Code, and Gemini CLI, live `Agent Context` Markdown preview, 1-click **Rovo Audit**, and **Re-scan**.

### 3. SpecGuard Architect Hub (`jira:globalPage` & `jira:projectPage` — Atlassian Design System `--ds-*` Custom UI)
- **Native Atlassian Look & Feel:** Styled with `--ds-*` theme tokens (`view.theme.enable()`), supporting both a global multi-project switcher and an auto-scoped Jira project sidebar view.
- **Command Center Header & KPIs:** Compliance Score Ring, 9 KPI cards (*Governed Specs*, *Tracked Tickets*, *Active Conflicts*, *Spec Drift*, *Shipped Drift*, *Audited Waivers*, *Expired Waivers*, *Uncovered Risk*, *Agent Verified*), inline **Ask Rovo** prompt, **Re-scan All**, and **Dismiss Outdated Across Project**.
- **Interactive SVG Dependency Map & Blast Radius:**
  - Bipartite graph (Confluence Specs ↔ Jira Tickets) with doc-type and health filter chips (*All*, *Conflicts Only*, *Shipped Drift Only*, *Expired Waivers*, *Spec Drift Only*).
  - Color-coded edges for conflicts (red), **Shipped Drift** (dashed red-orange), spec drift (amber), and agent-verified compliance (green).
  - Clickable **Spec Blast Radius** panel showing blast score, requirement changes (`vX → vY`), affected/shipped-drift tickets, **1-click Re-sync Affected Tickets**, and **1-click Migrate Active Tickets → Replacement Spec** for `SUPERSEDED` ADRs, plus **Outdated Specs on Open Tickets** and **Orphaned Specs (0 tickets)** coverage cards.
- **Ticket Governance & Triage Queues:**
  - **Expired Rule Waivers Queue**, **Shipped Feature Drift Queue** (with rule diffs, verified files, and **1-click Create Remediation**), and **Conflict Triage Queue** (with **1-click Ask Rovo**).
  - **Shadow Architecture — Uncovered High-Risk Tickets:** Flags open tickets touching sensitive keywords (`auth`, `oauth`, `payment`, `billing`, `pii`, `webhook`, `crypto`, `migration`, `token`, `secret`) with 0 linked specs and offers **1-click Scan & Govern**.
  - Filterable Ticket Governance table showing workflow status, linked spec pills, conflict/drift/waiver/`Expired` counts, verification + `Outdated` badges, and **1-click Re-scan**.
- **Audit & Waivers Log + Executive Export:** **Most-Waived Rules (Hotspots)** signal (flags rules waived 2+ times across the project for spec review), rule enforcement summary strip, chronological **Auditable Rule Waivers** feed (with expiry & follow-up ticket links), **Agent Compliance Reports** feed, and **1-click Executive Governance Report (Markdown)** copy/preview export.

### 4. Confluence Live Status Macro (`macro` — Native Forge UI Kit)
- Embedded directly on Confluence spec pages to display doc type, lifecycle, drift version delta, Blast Radius score, **1-click Migrate Active Tickets** on `SUPERSEDED` specs, and every governed Jira ticket with its Jira workflow status, live `COMPLIANT` / `DRIFT` / `SHIPPED DRIFT` / `CONFLICT` badge, `+N / -M rules` delta, and agent verification status.

### 5. Active Transition Gate (`jira:workflowValidator`) & Native JQL Indexing (`jira:entityProperty`)
- **Workflow Compliance Gate (`specguard-compliance-gate`):** Supports both **company-managed** and **team-managed** Jira projects; blocks transitions (e.g., *In Review → Done*) with a dynamic error message when unresolved `HIGH` conflicts, expired waivers, or unverified/outdated active `MUST`/`MUST NOT` rules exist. Fails open on transient internal errors by default to avoid blocking delivery (configurable via `gateFailClosed`).
- **Native JQL Issue Properties (`specguard`):** Mirrors structured governance state into Jira issue properties indexed via `jira:entityProperty` (`specguardStatus`, `specguardConflicts`, `specguardDrift`, `specguardExpiredWaivers`, `specguardVerified`, `specguardWaiverExpiry`) so Sprint Boards, Release pages, and Dashboards can run native JQL queries like `specguardStatus = "CONFLICT" OR specguardExpiredWaivers > 0 ORDER BY specguardConflicts DESC`.

### 5. Atlassian Rovo Agent, Reusable Skill & Actions (`rovo:agent` + `rovo:skill` + `action`)
- **SpecGuard Architect (`specguard-rovo-agent`):** Rovo agent with conversation starters for deep semantic ADR/BA audits and subtle cross-document contradiction detection.
- **Reusable Skill (`adr-compliance-audit`):** Portable `SKILL.md` workflow usable across Rovo agents.
- **3 Forge Actions:** `find-candidate-specs`, `get-issue-spec-state`, and `save-issue-guardrails` (strictly honoring `removedPageIds` and `pinnedPageIds`).

### 6. Forge-Hosted MCP Server (`rovo:mcp`) & Dual-Channel Native Jira Sync
- **4 MCP Tools on `mcp.atlassian.com`:**
  - `get-issue-guardrails` — active specs, Page IDs, `MUST`/`MUST NOT` rules, custom rules, auditable waivers, conflicts, `staleSpecs` (with `driftDiff`), `shippedDriftDetected` / `complianceReportOutdated` flags, blocking/retrofit instructions, and **MCP token-compression telemetry**.
  - `search-architecture-specs` — searches project-configured Confluence spaces & labels.
  - `get-compliance-checklist` — explicit verification items & `hasBlockingConflicts`.
  - `submit-compliance-report` — records `PASS`/`FAIL`/`WAIVED` file-path evidence and `verifiedSpecVersions` back to Jira and the Architect Hub.
- **Zero Private-Storage Trap:** Every update syncs idempotent **Jira Remote Links** (`globalId: specguard:confluence:{pageId}`) and a structured `<!-- SPECGUARD:MANAGED:v1 -->` **Agent Context** custom field (ADF & plain-text resilient), falling back automatically to a single in-place **Managed Comment** when no custom field is bound.

### 7. Project Settings & 60-Second Onboarding (`jira:projectSettingsPage` — Native Forge UI Kit)
- **Zero-Config Defaults & Discovery Controls:** Auto-discovered Confluence space selector, configurable spaces/labels/`minConfidence`, and auto-sync / managed-comment fallback toggles.
- **4 Team Terminology Presets:** 1-click label presets for *All Engineering & Product*, *Software Engineering*, *Product & BA*, and *Security & Compliance*.
- **1-Click `Agent Context` Field Creation:** Provisions and binds a Jira Paragraph custom field (`POST /rest/api/3/field`).
- **1-Click Full Demo Setup (6 Specs + 9 Tickets):** Seeds 6 Confluence specs (including real `v2` updates on `BA-004` & `ADR-005`) and 9 showcase Jira tickets (multi-spec auto-link, live HIGH conflict, superseded ADR, RFC 7807, GraphQL, HMAC webhooks, PII audit, live Spec Drift, and live Shipped Feature Drift on a `Done` + verified ticket).

### 8. Security, Platform Hygiene & Demo Harness
- **100% Runs on Atlassian (`nodejs22.x`):** Zero `@forge/llm`, zero external API keys, and zero `permissions.external.fetch` egress—enforced by [check-policy.mjs](./scripts/check-policy.mjs).
- **KVS Storage Hygiene (`NFR-07`):** Never persists raw Confluence HTML bodies; keeps every `@forge/kvs` entry strictly under 50 KB.
- **Before-vs-After Demo Harness:** Includes [demo-api/](./demo-api/) (`CLAUDE.md`, `GEMINI.md`, `.cursor/rules/specguard.mdc`, `SAMPLE_TICKET.md`) and [seed-docs/](./seed-docs/) for reproducible coding-agent compliance demos.

---

## Repository Structure

```text
├── forge-app/                  # Atlassian Forge app (100% TypeScript)
│   ├── manifest.yml            # Forge modules, Rovo agent/skill/MCP, triggers, scopes
│   ├── src/backend/            # Triggers, resolvers, Rovo/MCP actions, shared services
│   ├── src/frontend/           # Native UI Kit (issuePanel, projectSettingsPage, macro)
│   ├── src/shared/             # Types, constants, rule matchers, ADF/Markdown formatter
│   └── static/architect-hub/   # Atlassian Design System (--ds-*) Custom UI (Vite + React + TS)
├── seed-docs/                  # Reference ADR & BA Confluence seed specs
├── demo-api/                   # Sample TypeScript API repo for Before-vs-After agent demos
├── scripts/                    # Policy gate (NFR-01 / NFR-04) and build helpers
├── ARCHITECTURE.md             # Technical architecture, Mermaid flows, data contracts
├── BUSINESS_ANALYSIS.md        # Requirements (FR-01–FR-12, NFR-01–NFR-07) & sign-off matrix
├── PROJECT_OUTLINE.md          # Project outline & demo storyboard
└── AGENTS.md                   # Agentic SDLC rules and CI gates
```

---

## Local Build, Quality Gate & Deploy

```bash
# 1. Build the Architect Hub Custom UI bundle
npm run build:hub

# 2. Run Policy Gate (NFR-01/NFR-04), TypeScript typecheck, and Vitest unit tests
npm run check

# 3. Lint & deploy to Atlassian Forge
cd forge-app
forge lint
forge deploy -e development --non-interactive
```

---

## Key Documents
- [Project Outline](./PROJECT_OUTLINE.md) — Scope, ownership, and demo storyboard
- [Technical Architecture](./ARCHITECTURE.md) — System context, data contracts, Mermaid flows, Forge modules
- [Business Analysis & Verification Matrix](./BUSINESS_ANALYSIS.md) — Functional (`FR-01`–`FR-12`) & non-functional (`NFR-01`–`NFR-07`) requirements and final QA sign-off table
- [Agentic SDLC Guardrails](./AGENTS.md) — Engineering and CI policy gates
