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

## Key Capabilities

### 1. Jira Issue Panel (`jira:issuePanel` — Native Forge UI Kit)
- **Automatic Spec Linking:** Jira `created`/`updated` triggers run space- and label-scoped CQL + deterministic BM25 scoring (`0–100` confidence) and extract `MUST` / `MUST NOT` rules.
- **Conflict, Rule-Diff & Shipped Feature Drift Highlighting:** Highlights conflicting rules in red, clears heuristic conflicts when a rule is waived, and surfaces **Spec Drift Detected** (`v1 → v2`) with exact `+ Added` / `- Removed` `MUST`/`MUST NOT` rule diffs. When a Confluence spec changes **after** a ticket is already `Done` or `PASSED` agent verification, SpecGuard escalates it to a red **Shipped Feature Drift** alert, marks prior compliance reports as `OUTDATED`, lists previously verified files, and offers **1-click Remediation Ticket creation**.
- **Auditable Per-Rule Waivers & Custom Rules:** Unchecking a rule requires a **Waiver Reason** and logs the Jira user (`accountId` + `displayName`), timestamp, and reason. Engineers can also add ticket-specific `MUST` / `MUST NOT` rules.
- **Human Override Memory:** Removed (`removedPageIds`), pinned (`pinnedPageIds`), and resolved-conflict decisions persist across future auto-scans and Rovo audits.
- **1-Click Actions:** **Add Spec**, **+ Rule**, **MCP** (copy-paste setup modal for Cursor, Claude Code, Gemini + Payload Preview), **Rovo Audit**, and **Re-scan**.

### 2. SpecGuard Architect Hub (`jira:globalPage` & `jira:projectPage` — Atlassian Design System Custom UI)
- Styled natively with Atlassian Design System `--ds-*` theme tokens (`view.theme.enable()`).
- **Dependency Map & Blast Radius:** Interactive SVG bipartite graph (Confluence Specs ↔ Jira Tickets) with red conflict, dashed red-orange **Shipped Drift**, amber drift, and green verified edges, plus a clickable **Spec Blast Radius** panel (showing requirement changes `vX → vY`) and 1-click **Re-sync Affected Tickets**.
- **Ticket Governance & Shipped Drift Triage:** Project-wide compliance ring, KPI cards, Jira workflow status badges (`Done` / `In Progress`), a **Shipped Feature Drift Queue** with 1-click **Create Remediation**, filterable ticket table, and 1-click **Re-scan**.
- **Audit & Waivers Log:** Executive feed of all per-rule waivers (who/when/why) and coding-agent compliance reports, plus Markdown executive report export.

### 3. Confluence Live Status Macro & Proactive Drift (`macro` + `avi:confluence:updated:page`)
- **Confluence Live Status Macro:** Embedded on any Confluence spec page to show every governed Jira ticket, its Jira workflow status, live `COMPLIANT` / `DRIFT` / `SHIPPED DRIFT` / `CONFLICT` badge, rule-change counts (`+N / -M rules`), and Blast Radius score.
- **Proactive Spec Drift & Rule-Diff Trigger:** Editing a Confluence page automatically computes `MUST`/`MUST NOT` rule diffs (`addedMust`, `removedMust`, `addedMustNot`, `removedMustNot`) and flags `latestPageVersion` drift on affected Jira tickets in `@forge/kvs`.

### 4. Atlassian Rovo Agent & Reusable Skill (`rovo:agent` + `rovo:skill` + `action`)
- **SpecGuard Architect** uses the reusable `adr-compliance-audit` `SKILL.md` to run deep semantic audits across Confluence candidates, catch subtle protocol/business-rule contradictions, and sync guardrails back to Jira.

### 5. Closed-Loop Forge MCP Server (`rovo:mcp`) + Dual-Channel Jira Sync
- **4 MCP Tools:**
  - `get-issue-guardrails` — returns active specs, Page IDs, `MUST`/`MUST NOT` rules, auditable waivers, conflicts, `staleSpecs` (with `driftDiff`), `shippedDriftDetected` / `complianceReportOutdated` flags, and **MCP token-compression telemetry**
  - `search-architecture-specs` — searches project-configured Confluence spaces & labels
  - `get-compliance-checklist` — returns explicit verification items & `hasBlockingConflicts`
  - `submit-compliance-report` — lets coding agents report `PASS`/`FAIL`/`WAIVED` + file-path evidence back to Jira and the Architect Hub
- **Zero Private-Storage Trap:** Every update also syncs native **Jira Remote Links** and a structured `<!-- SPECGUARD:MANAGED:v1 -->` **Agent Context** custom field (or single in-place managed comment fallback).

### 6. 60-Second Judge & Team Onboarding (`jira:projectSettingsPage`)
- **Multi-Terminology Presets:** Defaults to `adr, rfc, prd, ba-spec, architecture, design-doc, security-policy` with 1-click Team Presets (*Software Engineering*, *Product & BA*, *Security & Compliance*).
- **1-Click Full Demo Setup:** Creates all 6 sample Confluence specs (including `v2` requirement updates on `BA-004` & `ADR-005`) + 9 showcase Jira tickets (multi-spec auto-link, live conflict, superseded ADR, live Spec Drift, and live Shipped Feature Drift on a `Done` + verified ticket) in one click.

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
