# SpecGuard — Codegeist 2026

> **Build with context. Ship with confidence.**
> A 100% Atlassian-native Forge app (zero external API keys, zero `@forge/llm` charges) that links Confluence ADRs and BA specs to Jira issues, detects deprecated or conflicting decisions via **Atlassian Rovo**, and exposes structured `MUST` / `MUST NOT` guardrails to coding agents through both **native Jira data** and a **Forge-hosted MCP Server (`rovo:mcp`)**.

## Key Documents
- [Project Outline](./PROJECT_OUTLINE.md) — 7-day execution plan, ownership split, demo storyboard
- [Technical Architecture](./ARCHITECTURE.md) — Single-file architecture, data contracts, Mermaid flows, Forge manifest blueprint
- [Business Analysis & Verification Matrix](./BUSINESS_ANALYSIS.md) — Functional (`FR-01`–`FR-10`) & non-functional (`NFR-01`–`NFR-07`) requirements and final QA sign-off table
- [Agentic SDLC Guardrails](./AGENTS.md) — Rules and gates for humans and coding agents

## Local Quality Gate
```bash
npm run check
```
Runs the policy gate (`NFR-01`/`NFR-04`), TypeScript typecheck, and unit tests. Always run `forge lint` inside `forge-app/` before deploying to Atlassian Forge.
