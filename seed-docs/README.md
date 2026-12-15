# SpecGuard Seed Docs — Confluence Setup Guide

Copy these 6 specification pages into a Confluence space (e.g., `ENG`) and apply the labels listed at the top of each file.

## 2-Minute Judge & Demo Setup
1. Create a Confluence Space named **Engineering** (key: `ENG`).
2. Create 6 pages by copying the content from:
   - `ADR-001-legacy-prisma-orm.md` → labels: `adr`, `deprecated`
   - `ADR-002-drizzle-orm-repositories.md` → label: `adr`
   - `ADR-003-webhook-hmac-idempotency.md` → label: `adr`
   - `BA-004-subscription-cancellation-audit.md` → label: `ba-spec`
   - `ADR-005-rfc7807-error-responses.md` → label: `adr`
   - `ADR-006-graphql-public-api.md` → label: `adr` *(optional: creates an intentional REST vs. GraphQL conflict with ADR-003 for demonstrating Conflict Alerts)*
3. In Jira, open **Project Settings → SpecGuard Settings**, set Confluence Space to `ENG`, and click **Save Settings** (optionally click **1-Click Create Agent Context Field**).
4. Create a Jira issue using the text in `../demo-api/SAMPLE_TICKET.md` and watch SpecGuard auto-link, flag `ADR-001` as Superseded, and detect the `ADR-003` vs `ADR-006` conflict!

## Optional Jira Automation → Rovo Agent Recipe
1. In Jira **Project Settings → Automation**, create a rule triggered on **Issue Created**.
2. Add action **Use Rovo Agent** → select **SpecGuard Architect**.
3. Prompt: `Audit {{issue.key}} using your adr-compliance-audit skill and sync the guardrails.`
