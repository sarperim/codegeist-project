---
name: adr-compliance-audit
description: Reusable Rovo skill for auditing Jira tickets against Confluence ADRs and BA specifications, detecting deprecated or conflicting decisions, and producing MUST/MUST NOT coding-agent guardrails.
---

# ADR & BA Spec Compliance Audit Skill

Use this 5-step methodology whenever auditing a Jira work item for engineering and business-analysis compliance:

## Step 1: Load Ticket & Human Override State
- Invoke `get-issue-spec-state` with the target `issueKey`.
- Note:
  - `issue.summary`, `issue.descriptionText`, and `issue.labels`.
  - `state.removedPageIds` (human deny-list — **never** re-propose these pages unless explicitly instructed by the user).
  - `state.pinnedPageIds` (human-pinned pages — **always** retain these).

## Step 2: Retrieve Pre-Filtered Confluence Candidates
- Invoke `find-candidate-specs` with `projectKey` and an optional keyword `query` derived from the ticket's core domain nouns (e.g., `webhook`, `subscription`, `drizzle`, `audit`).

## Step 3: Evaluate Relevance, Lifecycle & Rules
For each candidate page:
1. **Relevance (`0–100`):** Determine whether the ADR/BA spec directly constrains how this ticket must be designed, stored, secured, or verified.
2. **Lifecycle Status:** Classify as `ACTIVE`, `DEPRECATED`, `SUPERSEDED` (record `supersededByRef`), or `DRAFT`.
3. **Extract `MUST` / `MUST NOT` Rules:** Distill concrete, testable constraints from prose and bullet lists (max 5 `mustRules` and 5 `mustNotRules` per doc).

## Step 4: Detect Cross-Document Conflicts
Compare every pair of `ACTIVE` matched documents:
- Look for contradictory technology choices (e.g., REST-only vs GraphQL-only, Drizzle vs Prisma), conflicting auth/security requirements, or incompatible error formats.
- Emit a `HIGH` `ConflictAlert` with `pageIds`, a concise `summary`, and a concrete `recommendation` instructing coding agents to pause and ask a human before implementing.

## Step 5: Persist & Sync Guardrails
- Invoke `save-issue-guardrails` with the audited `docs` and `conflicts` arrays.
- Report a structured summary to the user listing:
  - Active specs & Page IDs synced
  - Deprecated/superseded warnings
  - Any blocking conflicts requiring human resolution
