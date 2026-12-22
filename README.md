![SpecGuard](docs/images/banner.png)

[![CI](https://github.com/sarperim/codegeist-project/actions/workflows/ci.yml/badge.svg)](https://github.com/sarperim/codegeist-project/actions/workflows/ci.yml)
![Atlassian Forge](https://img.shields.io/badge/Atlassian-Forge-0C66E4)
![TypeScript](https://img.shields.io/badge/TypeScript-Node%2022-3178C6)
![Codegeist 2026](https://img.shields.io/badge/Codegeist-2026-172B4D)

**When a Confluence decision changes, every Jira ticket and every AI coding agent knows.**

[Watch the demo (2:10)](https://youtu.be/B4GkzR52pn0) · [Devpost page and install links](https://devpost.com/software/chitchat-we2mcg) · [Architecture](./ARCHITECTURE.md)

---

## Team Members

| Name | Role | GitHub |
|:---:|:---:|:---:|
| Sarp Ercan | Co-Creator & Full-Stack Engineer | [@sarperim](https://github.com/sarperim) |
| Mehmet Akif Elem | Co-Creator & Full-Stack Engineer | [@AidenLM](https://github.com/AidenLM) |

---

## Product Description

Jira tickets say **what** to build. The rules for **how** to build it (the approved ORM, how webhooks are signed, what may never be logged) sit in Confluence, where AI coding agents rarely look. The code looks fine and breaks a decision the team already made. When a decision changes, nobody goes back to the tickets built on the old one.

SpecGuard is an Atlassian Forge app that connects the two. It finds the Confluence specs that apply to a ticket, puts their MUST / MUST NOT rules on it, hands those rules to coding agents over MCP, and flags the work when a spec changes, even if the ticket is already Done.

<details>
  <summary><b>Türkçe açıklama</b></summary>

Jira bileti **ne** yapılacağını söyler. **Nasıl** yapılacağının kuralları (hangi ORM kullanılır, webhook nasıl imzalanır, neler loglanamaz) ise Confluence'ta durur ve AI kodlama agent'ları oraya nadiren bakar. Kod düzgün görünür ama ekibin çoktan aldığı bir kararı çiğner. Karar değiştiğinde de eski karara göre yapılmış biletlere kimse dönüp bakmaz.

SpecGuard bu ikisini birbirine bağlayan bir Atlassian Forge uygulamasıdır. Bilete uygun Confluence sayfalarını bulur, içlerindeki MUST / MUST NOT kurallarını bilete taşır, bu kuralları MCP üzerinden kodlama agent'larına verir ve bir karar değiştiğinde etkilenen işi işaretler. Bilet Done olsa bile.

</details>

---

## Demo Video

[![Watch the SpecGuard demo](https://img.youtube.com/vi/B4GkzR52pn0/maxresdefault.jpg)](https://youtu.be/B4GkzR52pn0)

---

## App Screenshots

### A spec changed after the ticket shipped

A new rule was added to a Confluence page. The ticket was already Done, so SpecGuard shows the exact rule that was added and the files verified against the old version.

![Shipped feature drift on a Done ticket](docs/images/shipped-drift.jpg)

### Architect Hub

Every spec, every ticket it governs, and what needs attention.

![Architect Hub map](docs/images/hub-map.jpg)

<details>
  <summary><b>More screenshots</b></summary>

### Trace one spec to every ticket it affects
![Spec blast radius](docs/images/hub-trace.jpg)

### Two specs that contradict each other
![Conflicting specifications](docs/images/conflict.jpg)

### Rules on the Jira ticket
![MUST and MUST NOT rules](docs/images/rules.jpg)

### Waiving a rule, with a reason and an expiry date
![Waiver form](docs/images/waiver.jpg)

### What a coding agent receives
![Agent context payload](docs/images/mcp-payload.jpg)

</details>

---

## Product Features

### 1. Automatic spec linking
- Runs when a ticket is created or edited, and searches the Confluence spaces and labels you choose.
- Ranks pages with a deterministic BM25 scorer. The ticket title counts most, then labels and components, then the description.
- Extracts MUST / MUST NOT rules and reads each page's status: active, deprecated, superseded or draft.

### 2. Conflict detection
- Finds specs that contradict each other, and tickets that ask for something a spec forbids.
- Understands context: "encrypt data at **rest**" is not about **REST** APIs.
- The **SpecGuard Architect** Rovo agent looks for subtler contradictions on demand.

### 3. Spec drift, including shipped work
- Editing a spec in Confluence shows which rules were added or removed on every affected ticket.
- If the ticket is already Done, it becomes **Shipped Feature Drift**, with a 1-click remediation ticket.

### 4. Guardrails for coding agents
- Claude Code, Cursor and Gemini CLI read a ticket's rules over MCP before writing code.
- When they finish, they file a PASS / FAIL / WAIVED report with file paths back to Jira.

### 5. People stay in charge
- Remove a wrong match or pin a page. Later scans respect that choice.
- Waive a rule with a reason, an owner and an optional 14-day expiry.
- Add ticket-specific rules of your own.

### 6. Architect Hub
- **Map:** specs, rules and tickets in one graph.
- **Queue:** everything that needs a decision, with blocking items first.
- **Tickets:** health, linked specs, agent report and workflow gate for each ticket.
- **Audit:** waivers, most-waived rules and agent reports.

### 7. Workflow gate and JQL
- An optional workflow validator stops a ticket from moving on while it has an open HIGH conflict, an expired waiver or unverified rules.
- SpecGuard status is searchable in Jira: `specguardStatus = "CONFLICT"`.

### 8. Confluence live status macro
- Shows, on the spec page itself, which Jira tickets depend on it and how they are doing.

---

## Target Audience

| Who | What they get |
|---|---|
| **Architects and tech leads** | See which work a decision affects before and after they change it |
| **Engineers** | The rules for a ticket, on the ticket |
| **AI coding agents** | A short list of rules instead of whole Confluence pages |
| **Engineering managers** | A record of who waived what, why, and until when |

---

## How It Works

```mermaid
flowchart LR
  subgraph Confluence
    S[ADRs, RFCs, PRDs, policies]
    M[Live status macro]
  end
  subgraph Forge[SpecGuard on Atlassian Forge]
    E[Matching, rules, conflicts, drift]
    K[(Forge KVS)]
    R[Rovo agent and skill]
    X[MCP server]
  end
  subgraph Jira
    P[Issue panel]
    H[Architect Hub]
    G[Workflow gate and JQL]
  end
  A[Claude Code, Cursor, Gemini CLI]

  S -- page updated --> E
  P -- issue created or edited --> E
  E <--> K
  E --> P & H & G & M
  R <--> E
  X <--> E
  A -- get guardrails --> X
  A -- submit report --> X
```

The rule engine is deterministic TypeScript, so results are repeatable and explainable. Rovo is used only where judgment is needed. Everything runs on Forge: no external servers, no API keys, no outbound calls and no Forge LLM usage. A CI check fails the build if that changes.

More detail: [ARCHITECTURE.md](./ARCHITECTURE.md)

---

## Tech Stack

| Area | Technology |
|---|---|
| Platform | Atlassian Forge, `nodejs22.x` |
| Language | TypeScript |
| Jira and Confluence UI | Forge UI Kit (`@forge/react`) |
| Architect Hub | React, Vite, Atlassian design tokens |
| Storage | `@forge/kvs` (raw Confluence pages are never stored) |
| AI | `rovo:agent`, `rovo:skill` and three Forge actions |
| Coding agents | `rovo:mcp` with four tools |
| Quality | Vitest, `tsc`, policy gate, GitHub Actions |

<details>
  <summary><b>Forge modules</b></summary>

| Module | Used for |
|---|---|
| `jira:issuePanel`, `jira:issueContext` | SpecGuard on the ticket |
| `jira:globalPage`, `jira:projectPage` | Architect Hub |
| `jira:projectSettingsPage` | Settings and demo setup |
| `jira:workflowValidator` | Compliance gate |
| `jira:entityProperty` | JQL search |
| `macro` | Confluence live status |
| `trigger` | Issue created, issue updated, page updated |
| `rovo:agent`, `rovo:skill`, `action` | SpecGuard Architect |
| `rovo:mcp` | MCP server |

</details>

<details>
  <summary><b>MCP tools</b></summary>

| Tool | What it does |
|---|---|
| `mcp-get-issue-guardrails` | Active specs, rules, waivers, conflicts and drift for a ticket |
| `mcp-search-specs` | Searches the project's Confluence specs |
| `mcp-get-checklist` | Checklist for the agent to verify its own work |
| `mcp-submit-compliance-report` | Saves the agent's report and file paths to Jira |

</details>

---

## Try It

You need an Atlassian Cloud site with **Jira and Confluence**. Rovo is only needed for the agent.

1. Open the install links on the [Devpost page](https://devpost.com/software/chitchat-we2mcg) and install SpecGuard **twice on the same site**: once for Jira, once for Confluence. The Confluence install can take several minutes.
2. In a Jira project, go to **Project settings > Apps > SpecGuard Settings** (newer sites say "Space settings").
3. Pick a Confluence space and click **1-Click Full Demo Setup**. It creates 6 specs and 9 tickets.
4. Open the REST vs GraphQL ticket to see a conflict, then open **SpecGuard Hub**.
5. Edit a demo spec in Confluence, add a line starting with `MUST:`, publish, and reopen a linked ticket.

If a new ticket shows "0 Linked Specs", Confluence is still indexing the pages. Wait a minute and click **Re-scan**.

<details>
  <summary><b>Connect a coding agent over MCP</b></summary>

A site admin first turns on **Expose tools to MCP-compatible apps** in **Atlassian Administration > Apps > Sites > your site > Connected apps > SpecGuard**.

```bash
claude mcp add --transport http atlassian https://mcp.atlassian.com/v2/mcp
claude mcp add --transport http specguard https://mcp.atlassian.com/forge/287a1a84-bf5e-4270-a482-bfdb508bed49
```

For Cursor and Gemini CLI, copy the config from the **MCP** button in the SpecGuard panel. [demo-api](./demo-api) is a small sample project to try it on.

</details>

---

## Development

Requires Node.js 22 and the [Forge CLI](https://developer.atlassian.com/platform/forge/getting-started/).

```bash
git clone https://github.com/sarperim/codegeist-project.git
cd codegeist-project

# Install
npm --prefix forge-app ci
npm --prefix forge-app/static/architect-hub ci

# Build the Architect Hub
npm run build:hub

# Policy gate, type check and unit tests
npm run check
```

To deploy your own copy, run `forge register` in `forge-app` first, then:

```bash
cd forge-app
forge lint
forge deploy -e development
forge install -e development
```

To work on the Architect Hub without a Jira site, run it on sample data:

```bash
npm --prefix forge-app/static/architect-hub run dev:mock
```

<details>
  <summary><b>Repository structure</b></summary>

```text
├── forge-app/
│   ├── manifest.yml            Forge modules, Rovo agent, MCP server, scopes
│   ├── src/backend/            Triggers, resolvers, Rovo and MCP actions, services
│   ├── src/frontend/           Issue panel, settings page, Confluence macro
│   ├── src/shared/             Types, constants, formatting
│   └── static/architect-hub/   Architect Hub (React + Vite)
├── seed-docs/                  Sample ADRs and business specs
├── demo-api/                   Sample API project for coding agent demos
├── scripts/                    Policy gate and helpers
└── docs/images/                README images
```

</details>

---

## Project Documents

- [Architecture](./ARCHITECTURE.md): system design, data contracts and flows
- [Business analysis](./BUSINESS_ANALYSIS.md): requirements and acceptance criteria
- [Project outline](./PROJECT_OUTLINE.md): scope and plan
- [Sample specs](./seed-docs/README.md): the ADRs used in the demo

---

## Codegeist 2026

SpecGuard was built for [Codegeist 2026](https://codegeist2026.devpost.com/) in the **Apps for Software Teams** category.
