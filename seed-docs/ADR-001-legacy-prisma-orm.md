# ADR-001: Legacy Prisma ORM Usage

- **Labels:** `adr`, `deprecated`
- **Status:** Superseded by ADR-002

## Context
Early prototypes used Prisma Client directly inside HTTP route handlers for subscription and billing queries.

## Decision
- **MUST:** Use Prisma Client for PostgreSQL database queries. *(Superseded)*
- **MUST NOT:** Write Drizzle repositories. *(Superseded)*

> **Note:** This decision is superseded by **ADR-002: Database Access via Drizzle ORM Repositories**. Do not use Prisma in new endpoints or services.
