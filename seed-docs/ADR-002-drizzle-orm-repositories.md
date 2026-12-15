# ADR-002: Database Access via Drizzle ORM Repositories

- **Labels:** `adr`
- **Status:** Accepted

## Context
To keep bundle sizes predictable, enforce strict SQL typing, and centralize database access, all services are migrating from Prisma to Drizzle ORM.

## Decision & Constraints
- **MUST:** Route all PostgreSQL reads and writes through Drizzle ORM repository modules under `src/db/repositories/`.
- **MUST:** Use parameterized Drizzle query builders for every subscription, webhook, and audit table operation.
- **MUST NOT:** Import `@prisma/client` or instantiate Prisma Client anywhere in the codebase.
- **MUST NOT:** Execute raw string-interpolated SQL queries inside HTTP handlers or controllers.
