---
name: adr-compliance-audit
description: Reusable Rovo skill for auditing Jira tickets against Confluence ADRs, RFCs, PRDs, BA specs, and Security Policies—detecting deprecated or conflicting decisions, checking ticket proposals against active rules, and producing MUST/MUST NOT coding-agent guardrails.
---

# ADR & BA Spec Compliance Audit Skill

## When to Use This Skill
Invoke this skill whenever an engineer, architect, BA, or automation workflow needs to:
- Audit a Jira issue against institutional decisions documented in Confluence (`adr`, `rfc`, `prd`, `ba-spec`, `architecture`, `design-doc`, `security-policy`).
- Detect subtle semantic contradictions between two active specifications (or between the Jira ticket's proposal and an active `MUST NOT` rule).
- Distill prose-heavy Confluence documents into concrete, testable `MUST` / `MUST NOT` rules for AI coding agents consuming SpecGuard via MCP.

## Required Inputs
- `issueKey` (required): Jira issue key (e.g., `PROJ-12`).
- `projectKey` (derived from `get-issue-spec-state` if omitted): Jira project key (e.g., `PROJ`).

---

## Audit Methodology (6 Steps)

### Step 1: Load Ticket & Human Override State
1. Call `get-issue-spec-state` with `issueKey`.
2. Inspect and record:
   - `issue.summary`, `issue.descriptionText`, `issue.labels`, and `issue.components`.
   - `state.removedPageIds` — human deny-list.
   - `state.pinnedPageIds` — human-pinned specs.
   - `state.disabledRules` / `state.ruleWaivers` — active ticket-level rule waivers.
   - `state.resolvedConflictIds` — conflicts already resolved by a human.

### Step 2: Retrieve Pre-Filtered Confluence Candidates
1. Call `find-candidate-specs` with `projectKey` and an optional focused `query` built from the ticket's domain nouns (e.g., `webhook`, `subscription`, `drizzle`, `audit`, `graphql`, `kafka`).
2. If the first query returns few results, call `find-candidate-specs` once more without `query` to review the project's top labeled specs.

### Step 3: Evaluate Relevance, Lifecycle & Rule Extraction
For each candidate page (skipping any `pageId` in `state.removedPageIds`):
1. **Relevance (`0–100`):** Score how directly the spec constrains architecture, data storage, API contracts, security, or acceptance behavior for this ticket. Keep candidates scoring `>= 45` plus every `pageId` in `state.pinnedPageIds`.
2. **Lifecycle Status:** Classify strictly as:
   - `SUPERSEDED` — marked superseded in title, labels, or status header; record `supersededByRef` (e.g., `ADR-002`).
   - `DEPRECATED` — marked deprecated/obsolete without a named successor.
   - `DRAFT` — work-in-progress RFC/ADR not yet accepted.
   - `ACTIVE` — current accepted standard.
3. **Rule Extraction (`MUST` / `MUST NOT`):**
   - Extract concrete, testable engineering or BA constraints from both bullet lists and prose (up to **15** `mustRules` and **15** `mustNotRules` per document).
   - Keep each rule atomic, specific, and under 220 characters. Do not invent requirements not supported by the page excerpt.

### Step 4: Pairwise Cross-Document Contradiction Matrix
Compare every pair `(Doc A, Doc B)` of `ACTIVE` matched specifications:
- Check protocol mandates (e.g., REST-only vs GraphQL-only, sync vs async).
- Check library/storage mandates (e.g., Drizzle vs Prisma, Redis vs stateless edge, Kafka vs SQS).
- Check security, auth, PII, error-envelope, and deletion semantics (e.g., soft-delete vs hard-delete, JWT vs cookies).
- When two active docs cannot both be satisfied on this ticket, emit a `ConflictAlert` with:
  - `severity`: `"HIGH"` for mutually exclusive architectural mandates; `"MEDIUM"` for ambiguous overlap needing clarification.
  - `pageIds`: exact pair `[pageIdA, pageIdB]`.
  - `summary`: crisp one-sentence explanation naming both specs and the clashing mandate.
  - `recommendation`: actionable next step telling coding agents to pause and ask a tech lead/architect before implementing.

### Step 5: Ticket-vs-Rule Compliance Check
Compare the Jira ticket's own `summary` and `descriptionText` against every `ACTIVE` document's `mustNotRules` (ignoring rules waived in `state.disabledRules`):
- If the ticket explicitly proposes an approach forbidden by an active `MUST NOT` rule (and is *not* a migration/removal ticket eliminating that technology), emit a `HIGH` `ConflictAlert` referencing `[doc.pageId]` recommending either aligning the ticket or recording an auditable rule waiver.

### Step 6: Persist & Summarize
1. Call `save-issue-guardrails` with `issueKey`, `docsJson`, and `conflictsJson`.
2. Return a structured summary to the user:
   - **Active Specs Synced** (title, Page ID, docType, confidence, key rules)
   - **Deprecated / Superseded Warnings** (with successor reference)
   - **Conflicts & Blocking Status** (whether coding agents may proceed via MCP or must pause for an architectural decision)

---

## Output Contract (`save-issue-guardrails`)

### `docsJson` (JSON array of `MatchedDocResult`)
```json
[
  {
    "pageId": "12345678",
    "docType": "ADR",
    "lifecycleStatus": "ACTIVE",
    "confidence": 94,
    "rationale": "Mandates Drizzle ORM repositories for all PostgreSQL subscription tables.",
    "mustRules": [
      "Route all PostgreSQL reads and writes through Drizzle ORM repositories under src/db/repositories/."
    ],
    "mustNotRules": [
      "Import @prisma/client or execute raw string-interpolated SQL."
    ],
    "verificationChecks": [
      "MUST: All DB queries use src/db/repositories/ with Drizzle ORM",
      "MUST NOT: Zero Prisma imports or interpolated SQL introduced"
    ]
  }
]
```

### `conflictsJson` (JSON array of `ConflictAlert`)
```json
[
  {
    "id": "rovo:2001:2006",
    "severity": "HIGH",
    "pageIds": ["2001", "2006"],
    "summary": "ADR-003 requires REST POST endpoints under /webhooks/*, while ADR-006 forbids new REST endpoints on the public API gateway.",
    "recommendation": "Pause implementation and confirm with an architect whether provider webhooks are exempt from the GraphQL-only public gateway rule.",
    "detectedBy": "ROVO"
  }
]
```

---

## Worked Examples

### Example 1: Subtle Cross-Document Contradiction (REST Webhook vs GraphQL-Only Gateway)
- **Ticket:** `PROJ-12` — *"Expose public REST webhook gateway endpoint for GraphQL billing clients"*
- **Matched Active Docs:**
  - `ADR-003` (`pageId: "2003"`): `MUST` expose incoming provider webhooks as dedicated REST POST endpoints under `/webhooks/*` with `X-Signature-256` HMAC verification.
  - `ADR-006` (`pageId: "2006"`): `MUST` serve all newly added external endpoints through `/graphql`; `MUST NOT` expose new REST endpoints on the public API gateway.
- **Audit Output:** Both docs saved as `ACTIVE`; emits `HIGH` conflict `rovo:2003:2006` instructing coding agents to pause before writing code until an architect grants a waiver or scopes webhooks off the public gateway.

### Example 2: Prose-Heavy ADR Distilled into Atomic Rules
- **Confluence Excerpt (`pageId: "3042"`, `ADR-014: Event Bus Standard`):**
  *"After evaluating RabbitMQ and AWS SQS, platform engineering standardized on SQS FIFO queues for all billing and ledger workflows. Teams should avoid standing up self-managed Kafka clusters in the core monolith due to operational overhead."*
- **Extracted Guardrails:**
  - `mustRules`: `["Use AWS SQS FIFO queues for all billing and ledger asynchronous workflows."]`
  - `mustNotRules`: `["Stand up or depend on self-managed Kafka clusters in the core monolith."]`

---

## Hard Guardrails
1. **Never re-add denied pages:** Any `pageId` in `state.removedPageIds` MUST be omitted from `docsJson`.
2. **Never invent page IDs or URLs:** Only emit `pageId` values returned by `find-candidate-specs` or already present in `get-issue-spec-state`. (The backend verifies all IDs and reconstructs canonical titles and URLs server-side.)
3. **Preserve human decisions:** Retain all `state.pinnedPageIds`, respect active waivers in `state.disabledRules`, and do not reopen conflicts already resolved in `state.resolvedConflictIds`.
4. **Cap output size:** Emit at most 15 docs and 10 conflicts per audit to keep Jira Agent Context and MCP payloads crisp.
