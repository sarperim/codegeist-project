# SpecGuard — Agentic SDLC Guardrails (`AGENTS.md`)

Read [ARCHITECTURE.md](./ARCHITECTURE.md) and [BUSINESS_ANALYSIS.md](./BUSINESS_ANALYSIS.md) before making architectural or behavioral changes.

## Hard Constraints (Enforced by CI Policy Gate)
1. **Zero `@forge/llm` usage:** Do **not** declare a `llm:` module in `manifest.yml` or install/import `@forge/llm` (Codegeist 2026 provides no Forge LLM credits).
2. **Zero external API keys / zero external egress:** Do **not** add `permissions.external.fetch` in `manifest.yml` or install external LLM SDKs (`openai`, `@anthropic-ai/sdk`, `@google/genai`, `@google/generative-ai`). All AI reasoning runs natively through Atlassian Rovo (`rovo:agent`, `rovo:skill`, `action`).
3. **Single shared service core:** Keep all business logic inside `forge-app/src/backend/services/`. Triggers, UI Kit resolvers, Rovo actions, and `rovo:mcp` handlers must stay thin wrappers calling services.
4. **KVS hygiene (`NFR-07`):** Never store raw Confluence HTML/body text inside `@forge/kvs`. Persist only structured metadata, rules, overrides, and `sourceHash`.
5. **Loop safety (`NFR-03`):** Every `avi:jira:updated:issue` handler must short-circuit when `sourceHash` (`summary + description + labels`) is unchanged.
6. **Human overrides win (`FR-05`):** Auto-scans and Rovo actions must never re-add a `pageId` present in `removedPageIds[]`.

## Team Ownership Lanes (Avoid Merge Conflicts)
- **Person A (Backend, Rovo & Forge MCP):** `forge-app/manifest.yml`, `forge-app/src/backend/**`
- **Person B (UI Kit, Seed Docs & Demo):** `forge-app/src/frontend/**`, `seed-docs/**`, `demo-api/**`
- **Shared Contract:** Coordinate before changing `forge-app/src/shared/types.ts`.

## Definition of Done (Every Task / PR)
1. Run `npm run check` from the repository root and confirm **all gates pass** (policy, typecheck, tests).
2. Before deploying to Forge, run `forge lint` inside `forge-app/`.
3. Reference the `FR-XX` / `NFR-XX` requirement IDs from `BUSINESS_ANALYSIS.md` satisfied by your change.
