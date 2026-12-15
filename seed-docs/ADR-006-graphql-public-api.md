# ADR-006: Public Endpoints Must Use GraphQL Only

- **Labels:** `adr`
- **Status:** Accepted

## Context
To unify client SDK generation and schema introspection across web and mobile apps, the platform team standardized external endpoints on a single GraphQL gateway.

## Decision & Constraints
- **MUST:** Serve all newly added external endpoints through GraphQL mutations and queries on `/graphql`.
- **MUST NOT:** Expose new REST endpoints on the public API gateway.
