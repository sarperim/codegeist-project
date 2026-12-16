# SpecGuard — Business Analysis & Requirements Specification

> **Document Purpose:** Formal business requirements, acceptance criteria, and end-to-end verification checklist for **SpecGuard** (Codegeist 2026). Use **Section 6 (Final Verification & Sign-Off Matrix)** before submission to verify that the built product satisfies every functional, non-functional, and competition requirement.

---

## 1. Business Context & Objectives

### 1.1 Business Problem
Engineering organizations document critical technical and business guardrails—Architecture Decision Records (ADRs), Business Analysis (BA) specifications, security mandates, and compliance rules—in **Confluence**. Meanwhile, day-to-day feature work is tracked in **Jira**, where developers increasingly delegate implementation to AI coding agents (Claude Code, Cursor, Windsurf, Copilot).

Because Jira tickets rarely duplicate every relevant Confluence ADR or BA constraint, AI coding agents operate without institutional memory and routinely generate code that:
- Uses forbidden or deprecated libraries/patterns (violating active ADRs).
- Follows outdated, superseded documentation.
- Misses mandatory business/compliance requirements (e.g., non-PII audit trails, idempotency, error envelopes).
- Guesses arbitrarily when two documents contradict each other instead of escalating to an engineer.

### 1.2 Business Goals
1. **Prevent Spec Violations Before Code Is Written:** Automatically attach relevant Confluence ADRs/BA specs and explicit `MUST` / `MUST NOT` rules to Jira issues.
2. **Make Governance Natively Machine-Readable:** Expose approved guardrails to coding agents via both **Forge-hosted MCP (`rovo:mcp`)** and **native Jira data** (Remote Links + `Agent Context`), eliminating the private-storage context trap.
3. **Keep Humans in Control:** Provide fast, transparent human-in-the-loop review inside Jira (`jira:issuePanel`) whose overrides are permanently respected.
4. **Surface Risk Early:** Automatically flag `Deprecated` / `Superseded` specs and cross-document contradictions, supported by deep semantic audits via **Atlassian Rovo**.
5. **Win Codegeist 2026:** Deliver a polished, judge-installable, zero-external-key Forge app targeting **Apps for Software Teams** plus the **Best Agents (Rovo)** and **Best app with Atlassian MCP** bonus prizes.

---

## 2. Personas & Stakeholders

| Persona | Primary Need | Key Touchpoints |
| --- | --- | --- |
| **Software Engineer** | Wants their coding agent (Claude Code / Cursor) to obey team ADRs/BA specs automatically without copy-pasting Confluence pages into prompts. | Jira Issue Panel, Rovo Chat, IDE / CLI via MCP |
| **Tech Lead / Architect** | Wants deprecated ADRs flagged, conflicting decisions caught early, and project-level Confluence spaces/labels governed centrally. | Jira Project Settings, Conflict Alerts, Rovo Audit |
| **Jira Project Admin / Codegeist Judge** | Wants to install the Forge app via an installation link and see it work immediately without managing external API keys or complex Jira admin setup. | Forge Install Link, Project Settings 1-Click Setup, Zero-Config Fallback |
| **AI Coding Agent** | Needs deterministic, structured access to exact Confluence Page IDs, `MUST` / `MUST NOT` rules, active conflict warnings, and a self-verification checklist. | SpecGuard `rovo:mcp` Tools, Native Jira Remote Links & `Agent Context`, Confluence MCP |

---

## 3. Scope Boundaries

### In Scope (7-Day Delivery)
- **P0 (Mandatory Core):**
  - Per-project configuration (`jira:projectSettingsPage`) for Confluence spaces, labels, threshold, and sync mode.
  - Confluence CQL pre-filter + deterministic BM25 relevance scoring + `MUST`/`MUST NOT` & lifecycle extraction.
  - Automatic Jira `created` & `updated` event triggers with infinite-loop prevention.
  - Human-in-the-loop `jira:issuePanel` (Forge UI Kit) with Remove (deny-list), Search & Pin, and Re-scan.
  - Native Jira Remote Links + `Agent Context` custom field sync with zero-config managed-comment fallback.
  - Atlassian Rovo Agent (`rovo:agent`), reusable Skill (`rovo:skill`), and Forge Actions (`action`).
  - Forge-hosted MCP Server (`rovo:mcp`) exposing 4 structured guardrail/checklist/compliance-report tools on `mcp.atlassian.com` with token-budget telemetry.
  - SpecGuard Architect Hub (`jira:globalPage` & `jira:projectPage`) with interactive SVG Dependency Map, Blast Radius, Ticket Governance, and Audit & Waivers Log.
  - Confluence Live Status Macro (`macro`) and proactive Confluence Spec Drift trigger (`avi:confluence:updated:page`).
  - Reproducible Before-vs-After coding-agent demo + public YouTube video (< 5 min) + shared Forge installation link.
- **P1 (Planned Polish):**
  - 1-click creation of the `Agent Context` custom field from Project Settings.
  - Auto-discovered Confluence space selector in Project Settings.
  - Optional Jira Automation → Rovo Agent recipe.

### Explicitly Out of Scope (Non-Goals)
- External LLM API keys or `@forge/llm` paid API integration.
- Bitbucket / GitHub PR webhook diff scanning or CI/CD pipeline blocking.
- Multi-tenant external databases or off-Atlassian hosting.
- Teamwork Graph (TWG) API integration or Atlassian Marketplace paid listing (excluded to preserve quality for the 7-day deadline).
- Automatic editing or rewriting of Confluence ADR/BA pages.

---

## 4. Functional Requirements & Acceptance Criteria

### FR-01: Project Configuration & Zero-Config Onboarding (`P0`)
**Description:** Project admins must be able to configure which Confluence spaces, labels, confidence threshold, and Jira sync target SpecGuard uses for a Jira project, while new installs work out of the box with sensible defaults.

**Acceptance Criteria:**
- **AC-01.1:** Given a Jira project where SpecGuard has never been configured, when the app runs on an issue or opens settings, then default settings (`labels: ["adr", "rfc", "prd", "ba-spec", "architecture", "design-doc", "security-policy"]`, `autoSync: true`, `minConfidence: 45`, `commentFallback: true`) are applied without error, and 1-click Team Terminology Presets + 1-Click Full Demo Setup are available in Settings.
- **AC-01.2:** Given a project admin opens `SpecGuard Settings` (`jira:projectSettingsPage`), when they update Confluence spaces, discovery labels, auto-sync mode, or confidence threshold and click **Save**, then the settings persist in `@forge/kvs` and reload accurately on refresh.
- **AC-01.3:** Given no `Agent Context` custom field is configured yet, when the admin clicks **Create `Agent Context` Field** (`P1`) or leaves it unconfigured (`P0`), then SpecGuard either provisions/binds the field or transparently uses the managed Jira comment fallback without failing.

---

### FR-02: Confluence Document Discovery via CQL Pre-Filter (`P0`)
**Description:** SpecGuard must discover candidate documentation in Confluence using CQL filtered by configured spaces and labels, never scanning irrelevant personal notes or untagged pages.

**Acceptance Criteria:**
- **AC-02.1:** Given Confluence contains 6 pages labeled `adr` or `ba-spec` in space `ENG` and 5 unlabeled pages, when the CQL pre-filter executes for project `PROJ` configured to space `ENG`, then only the 6 labeled pages are returned as candidates.
- **AC-02.2:** Given a configured space has >25 matching pages, when the pre-filter executes, then results are bounded to at most 25 recently updated pages so execution stays well within Forge's 25-second timeout.
- **AC-02.3:** Given a Confluence page contains HTML/storage markup and info/warning macros, when normalized, then plain text and section headings are cleanly extracted without broken HTML tags appearing in rules.

---

### FR-03: Automatic Ticket Analysis & Deterministic `MUST` / `MUST NOT` Extraction (`P0`)
**Description:** When a Jira issue is created or its summary/description/labels change, SpecGuard must automatically rank relevant Confluence specs and extract structured `MUST` / `MUST NOT` guardrails and checklist items at $0 external LLM cost.

**Acceptance Criteria:**
- **AC-03.1:** Given a new Jira ticket *"Add webhook endpoint to process subscription cancellation events"* is created, when `avi:jira:created:issue` fires, then SpecGuard ranks relevant ADRs/BA specs (e.g., Drizzle ORM, Webhook HMAC/Idempotency, Subscription Audit Trail) above threshold with `0–100` confidence scores.
- **AC-03.2:** Given a matched ADR/BA page contains explicit positive (`MUST`, `REQUIRED`) and negative (`MUST NOT`, `DO NOT`, `NEVER`) rules, when parsed, then those constraints appear cleanly separated under `mustRules[]`, `mustNotRules[]`, and `verificationChecks[]`.
- **AC-03.3:** Given a ticket is updated with meaningful new scope in its description, when `avi:jira:updated:issue` fires, then SpecGuard re-evaluates candidates and updates linked specs while preserving human overrides.
- **AC-03.4:** Given a ticket has an empty description (summary only), when scanned, then SpecGuard scores using the summary without crashing.

---

### FR-04: Lifecycle Status & Cross-Document Conflict Detection (`P0`)
**Description:** SpecGuard must detect outdated (`DEPRECATED`, `SUPERSEDED`, `DRAFT`) specs and flag contradictions between linked active documents so neither humans nor coding agents follow stale or conflicting rules.

**Acceptance Criteria:**
- **AC-04.1:** Given a Confluence page has label `deprecated` / `superseded` or a header `Status: Superseded by ADR-002`, when analyzed, then its `lifecycleStatus` is marked `DEPRECATED` or `SUPERSEDED` (with replacement reference if present), a warning banner renders in the Jira panel, and its rules are excluded from active `MUST` enforcement.
- **AC-04.2:** Given two linked `ACTIVE` ADRs contain contradictory mandates (e.g., REST webhook vs GraphQL-only, or Drizzle `MUST` vs Prisma `MUST NOT` / `MUST`), when analyzed by the heuristic detector or Rovo audit, then a `ConflictAlert` is persisted, displayed prominently in the Jira Issue Panel, and surfaced in `Agent Context` + `rovo:mcp` output instructing coding agents to pause and ask a human.

---

### FR-05: Human-in-the-Loop Jira Issue Panel & Persistent Override Memory (`P0`)
**Description:** Engineers must be able to review, prune, manually attach, and re-scan linked specs inside Jira using Forge UI Kit, with human decisions permanently remembered across future auto-scans and Rovo audits.

**Acceptance Criteria:**
- **AC-05.1:** Given an engineer opens a Jira issue, when `jira:issuePanel` loads, then it displays linked specs with clickable Confluence URLs, Doc Type badges (`ADR`, `BA SPEC`), Lifecycle badges (`ACTIVE`, `DEPRECATED`), confidence percentages, `MUST` / `MUST NOT` bullets, audit source (`Auto-CQL` vs `Rovo Audited`), and any conflict/lifecycle banners.
- **AC-05.2:** Given an engineer clicks **Remove** on a false-positive linked spec, when the action completes, then the spec is removed from the panel, its Confluence Page ID is stored in `removedPageIds[]`, its Jira Remote Link is deleted, and `Agent Context` is updated.
- **AC-05.3:** Given a spec was previously removed by a human, when **Re-scan**, an `issue:updated` trigger, or a Rovo `save-issue-guardrails` action runs later, then the removed spec is **never** automatically re-added.
- **AC-05.4:** Given an engineer uses **Search & Add** to manually attach a Confluence page, when added, then it is stored in `pinnedPageIds[]`, its rules are extracted, it persists across future re-scans even if below the confidence threshold, and Jira Remote Links + `Agent Context` update immediately.

---

### FR-06: Native Jira MCP-Readable Sync (`P0`)
**Description:** Approved specs and guardrails must be synchronized to native Jira entities so any tool or agent reading the Jira issue natively sees exact Confluence Page IDs and constraints.

**Acceptance Criteria:**
- **AC-06.1:** Given 3 specs are approved on `PROJ-12`, when sync completes, then exactly 3 native Jira Remote Links exist on `PROJ-12` (with `globalId = specguard:confluence:{pageId}`), and running sync a second time creates **0 duplicates**.
- **AC-06.2:** Given a spec is removed from `PROJ-12`, when sync completes, then its corresponding Jira Remote Link is deleted while any unrelated user-created Remote Links remain untouched.
- **AC-06.3:** Given an `Agent Context` custom field is bound and writable on the issue screen, when sync completes, then the structured `<!-- SPECGUARD:MANAGED:v1 -->` Markdown block (with Page IDs, `MUST`/`MUST NOT`, conflicts, and checklist) is written to that custom field.
- **AC-06.4:** Given no `Agent Context` custom field is bound (or the field is not on the issue screen) and `commentFallback` is enabled, when sync completes, then SpecGuard creates or updates **in-place** a single managed Jira comment containing the exact same Markdown block without creating duplicate comments.

---

### FR-07: Atlassian Rovo Agent, Reusable Skill & Actions (`P0` — *Bonus Prize Gate*)
**Description:** SpecGuard must provide a working `rovo:agent`, a reusable `rovo:skill`, and Forge `action`s enabling deep semantic ADR/BA auditing directly in Rovo Chat (and optionally via Jira Automation).

**Acceptance Criteria:**
- **AC-07.1:** Given the app is installed on a Rovo-enabled Atlassian Cloud site, when a user opens Rovo Chat, then **SpecGuard Architect** (`rovo:agent`) is discoverable and responds with its configured conversation starters.
- **AC-07.2:** Given a user asks SpecGuard Architect to audit a Jira issue (e.g., *"Audit PROJ-12 for applicable ADRs and conflicts"*), when executed, then the agent invokes `get-issue-spec-state` and `find-candidate-specs`, applies the `adr-compliance-audit` `rovo:skill`, identifies relevant docs and semantic conflicts, and calls `save-issue-guardrails`.
- **AC-07.3:** Given `save-issue-guardrails` completes, when the user refreshes the Jira issue, then the Issue Panel reflects `Rovo Audited`, updated `MUST`/`MUST NOT` rules/conflicts appear, human `removedPageIds` remain respected, and Jira Remote Links + `Agent Context` are synced.
- **AC-07.4:** The `adr-compliance-audit` `rovo:skill` is declared in `manifest.yml` with a complete `SKILL.md` usable as a reusable skill by other Rovo agents.

---

### FR-08: Forge-Hosted MCP Server (`rovo:mcp`) (`P0` — *Bonus Prize Gate*)
**Description:** SpecGuard must expose a Forge-hosted MCP server via `rovo:mcp` with JSON-Schema-validated tools callable by external coding agents (Claude Code / Cursor) through `mcp.atlassian.com`.

**Acceptance Criteria:**
- **AC-08.1:** Given SpecGuard is deployed with the `rovo:mcp` module and `app.rovo` metadata, when an MCP client (Claude Code, Cursor, or Gemini) connects to Atlassian's managed MCP server, then SpecGuard's 4 tools (`Get Issue Guardrails`, `Search Architecture Specs`, `Get Compliance Checklist`, `Submit Compliance Report`) appear in tool discovery.
- **AC-08.2:** Given Claude Code / Cursor invokes `get-issue-guardrails(issueKey="PROJ-12")`, when executed, then it returns valid structured JSON containing active Confluence Page IDs, `mustRules`, `mustNotRules`, auditable `waivedRules`, `conflicts`, and `telemetry` (context token count & compression ratio).
- **AC-08.3:** Given Claude Code / Cursor invokes `search-architecture-specs(projectKey="PROJ", query="webhook")`, when executed, then it returns ranked Confluence spec matches scoped to the project's settings.
- **AC-08.4:** Given Claude Code / Cursor invokes `get-compliance-checklist(issueKey="PROJ-12")`, when executed, then it returns `hasBlockingConflicts` and an explicit list of `MUST`/`MUST NOT` checks for diff self-verification.
- **AC-08.5:** Given a coding agent finishes implementing `PROJ-12` and invokes `submit-compliance-report`, when executed, then SpecGuard persists the agent's pass/fail/waived file-path evidence and syncs it to Jira and the Architect Hub.

---

### FR-09: End-to-End Coding Agent Enforcement ("Before vs. After") (`P0`)
**Description:** Demonstrate measurably higher specification compliance when a coding agent implements a Jira ticket with SpecGuard enabled vs. without SpecGuard.

**Acceptance Criteria:**
- **AC-09.1 (Baseline "Before"):** Given `PROJ-12` without SpecGuard context, when Claude Code / Cursor implements `PROJ-12`, then it omits or violates at least 2 organization-specific ADR/BA rules (e.g., wrong ORM/SQL, missing webhook HMAC/idempotency, missing non-PII audit event).
- **AC-09.2 (With SpecGuard "After"):** Given `PROJ-12` synced by SpecGuard, when Claude Code / Cursor implements `PROJ-12` using MCP, then the agent:
  1. Calls SpecGuard's `get-issue-guardrails` (and/or reads `Agent Context`),
  2. Fetches the linked Confluence Page IDs via Confluence MCP,
  3. Produces code complying with 100% of active `MUST` / `MUST NOT` rules (and ignores deprecated `ADR-001`),
  4. Reports a completed `Self-Verification Checklist` against its diff.
- **AC-09.3 (Conflict Safety):** Given an unresolved `HIGH` conflict exists on the issue, when asked to implement the ticket, then the coding agent surfaces the conflict and asks the developer for a decision rather than silently guessing.

---

### FR-10: Codegeist 2026 Submission & Judge Testability (`P0`)
**Description:** All Devpost submission requirements must be fulfilled cleanly before the deadline.

**Acceptance Criteria:**
- **AC-10.1:** App is deployed to the `production` Forge environment and a working Forge **Installation Link** (*Start sharing your app*) is generated and tested on a clean project.
- **AC-10.2:** A public **YouTube demo video (< 5 minutes)** demonstrates: Before vs. After coding agent behavior, Jira Issue Panel & Project Settings, Architect Hub Dependency Map, Rovo Agent + Skill audit, and Forge `rovo:mcp` tool invocation.
- **AC-10.3:** Devpost form clearly selects **Apps for Software Teams**, declares both bonus prizes (**Best Agents — Rovo/Assignable agents** and **Best app with Atlassian MCP**), and includes clear judge testing instructions + sample ADR copy-paste snippets.

---

### FR-11: SpecGuard Architect Hub (`jira:globalPage` & `jira:projectPage`) (`P0`)
**Description:** Architects and engineering managers must have a cross-project command center inside Jira (styled natively with Atlassian Design System `--ds-*` tokens) to visualize Spec-to-Ticket dependencies, Blast Radius, Board Governance, and auditable Waivers/Compliance Reports.

**Acceptance Criteria:**
- **AC-11.1:** Opening **Apps → SpecGuard Hub** (`jira:globalPage`) or the project sidebar **SpecGuard Hub** (`jira:projectPage`) renders a Compliance Ring KPI header, interactive SVG **Dependency Map** (Confluence Specs ↔ Jira Tickets with red conflict and amber drift edges), and clickable **Spec Blast Radius** details.
- **AC-11.2:** Switching to **Ticket Governance** displays all tracked Jira tickets with spec counts, conflict/drift/waiver counts, agent verification status, and 1-click **Re-scan**.
- **AC-11.3:** Switching to **Audit & Waivers** displays all recorded per-rule waivers (who waived what, when, and why) and submitted `Agent Compliance Reports`.

---

### FR-12: Confluence Live Status Macro & Proactive Spec Drift (`P0`)
**Description:** Confluence spec authors must see which Jira tickets depend on their page directly inside Confluence, and editing a governed Confluence page must proactively flag Spec Drift on affected Jira tickets.

**Acceptance Criteria:**
- **AC-12.1:** Inserting the **SpecGuard Live Status** (`macro`) on a Confluence page lists all governed Jira tickets with live `COMPLIANT`, `DRIFT`, or `CONFLICT` badges.
- **AC-12.2:** Updating a Confluence page linked to one or more Jira tickets triggers `avi:confluence:updated:page` and updates `latestPageVersion` in `@forge/kvs` so affected Jira tickets immediately surface **Spec Drift Detected**.

---

## 5. Non-Functional Requirements (NFRs)

| ID | Category | Requirement | Verification Target |
| --- | --- | --- | --- |
| **NFR-01** | **Cost & Zero Egress** | App uses **zero external API keys**, **zero external network egress**, and **zero `@forge/llm` calls**. | `manifest.yml` contains no `llm:` module and no `permissions.external.fetch` block; `forge lint` passes cleanly. |
| **NFR-02** | **Performance** | Background auto-link completes in **< 5 seconds** for ≤ 25 candidate Confluence pages; `jira:issuePanel` loads persisted state in **< 2 seconds**. | Measured via Forge logs (`forge logs`) during Day 5 stress test. |
| **NFR-03** | **Loop Safety & Idempotency** | Updating `Agent Context`, Remote Links, or managed comments triggers **zero** infinite update loops and produces **zero** duplicate links or comments. | Confirmed via `forge logs` showing `sourceHash unchanged — skipping` after every sync and checking issue Remote Links/comments count after 3 consecutive re-scans. |
| **NFR-04** | **Security & Privacy** | Only least-privilege Jira/Confluence/KVS scopes declared; interactive reads respect Confluence permissions; zero PII or secrets logged. | Manual audit of `manifest.yml` scopes and `forge logs` output. |
| **NFR-05** | **Reliability & Fallback** | App degrades gracefully if `Agent Context` field is missing, description is empty, Confluence space has 0 labeled pages, or one page is malformed. | Tested across all 4 edge cases on Day 5 without unhandled exceptions or broken UI. |
| **NFR-06** | **UX & Design Quality** | Built cleanly with Forge UI Kit (`@forge/react`); every async action shows a loading state; empty/error states give clear user guidance. | Visual walkthrough on Jira Issue View and Project Settings page. |
| **NFR-07** | **Storage Hygiene** | Every `@forge/kvs` entry remains strictly **< 50 KB** (well under Forge's 240 KB cap) by never storing raw Confluence HTML bodies. | Verified by logging serialized byte length of `IssueSpecState` with 10 linked docs. |

---

## 6. Final Product Verification & Sign-Off Matrix

Use this checklist on **Day 5–7** to verify that the finished build meets every requirement before submitting to Codegeist 2026:

| Req ID | Priority | Verification Test | Expected Result | Status |
| --- | --- | --- | --- | --- |
| **FR-01** | P0 | Open `SpecGuard Settings` on fresh project → save spaces/labels → refresh | Defaults work out-of-box; custom settings persist cleanly | [ ] |
| **FR-02** | P0 | Seed 6 labeled + 5 unlabeled Confluence pages → run scan | Only labeled pages in configured spaces are evaluated (≤ 25) | [ ] |
| **FR-03** | P0 | Create `PROJ-12` (and edit description later) | Relevant ADRs/BA specs auto-link with scores + `MUST`/`MUST NOT` rules | [ ] |
| **FR-04** | P0 | Include 1 Deprecated/Superseded ADR + 1 conflicting ADR pair | Deprecated banner & Conflict Alert appear in panel, `Agent Context`, and MCP | [ ] |
| **FR-05** | P0 | Remove 1 doc, Pin 1 doc via Search & Add, then click Re-scan | Removed doc stays gone; pinned doc stays linked across re-scans | [ ] |
| **FR-06** | P0 | Inspect Jira Remote Links & `Agent Context` (and test without custom field) | Idempotent Remote Links; `Agent Context` updates (or single managed comment fallback) | [ ] |
| **FR-07** | P0 | Ask **SpecGuard Architect** in Rovo Chat to audit `PROJ-12` | Invokes actions + `rovo:skill`, catches subtle conflict, syncs `Rovo Audited` state | [ ] |
| **FR-08** | P0 | Connect Claude Code / Cursor to `mcp.atlassian.com` and call all 3 `rovo:mcp` tools | All 3 tools discoverable and return valid JSON guardrails & checklist | [ ] |
| **FR-09** | P0 | Run Before-vs-After coding agent test on `PROJ-12` | "Before" violates ≥2 ADRs; "After" obeys 100% of active rules & outputs checklist | [ ] |
| **FR-10** | P0 | Check production deploy, shared install link, public YouTube video (<5m), Devpost form | All deliverables verified before **Dec 22, 11:00 PM GMT+3** | [ ] |
| **FR-11** | P0 | Open **SpecGuard Hub** (`globalPage` & `projectPage`) → inspect Dependency Map, Blast Radius, Governance & Audit tabs | Graph, KPIs, waivers, and compliance reports render live from KVS | [ ] |
| **FR-12** | P0 | Insert **SpecGuard Live Status** macro on Confluence page + edit page version | Macro lists governed Jira tickets; edit triggers proactive Spec Drift | [ ] |
| **NFR-01** | P0 | Audit `manifest.yml` & `forge lint` | Zero external fetch egress, zero external API keys, zero `@forge/llm` | [ ] |
| **NFR-02** | P0 | Time trigger & UI panel load in `forge logs` | Auto-link < 5s; panel load < 2s | [ ] |
| **NFR-03** | P0 | Run 3 consecutive re-scans + check `forge logs` after sync | `sourceHash` stops loop immediately; 0 duplicate Remote Links/comments | [ ] |
| **NFR-04** | P0 | Inspect scopes & logs | Least-privilege scopes; no secrets or PII in logs | [ ] |
| **NFR-05** | P0 | Test empty description, 0 matching docs, and missing custom field | Zero crashes; clean UI empty states & automatic comment fallback | [ ] |
| **NFR-06** | P0 | Full UI walkthrough on Issue Panel & Project Settings | Native UI Kit polish; loading, empty, and error states all handled | [ ] |
| **NFR-07** | P0 | Measure serialized KVS state size with max linked docs | < 50 KB per key (no raw Confluence HTML stored) | [ ] |
