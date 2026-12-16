## Jira & SpecGuard Workflow
When asked to implement a Jira issue (e.g., `PROJ-1` or `PROJ-12`):
1. Call the SpecGuard MCP tool `get-issue-guardrails` for the issue key (and fetch the Jira issue via Atlassian MCP).
2. If `conflicts` contains any unresolved `HIGH` conflict between `ACTIVE` ADRs, stop and ask the user to resolve it before writing code.
3. Fetch every linked Confluence Page ID via Confluence MCP before designing or implementing.
4. Obey every `MUST` and `MUST NOT` rule and ignore any `DEPRECATED` or `SUPERSEDED` ADR.
5. After editing code, call `get-compliance-checklist` and verify every `MUST` / `MUST NOT` item against your diff, reporting pass/fail results.
