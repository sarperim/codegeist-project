# ADR-005: API Errors Must Follow RFC 7807 Problem Details

- **Labels:** `adr`
- **Status:** Accepted

## Context
Clients and monitoring pipelines rely on uniform machine-readable error envelopes across all backend services.

## Decision & Constraints
- **MUST:** Return `application/problem+json` responses following RFC 7807 (`type`, `title`, `status`, `detail`, `instance`) for all `4xx` and `5xx` HTTP errors.
- **MUST NOT:** Leak stack traces, database error messages, or internal secrets in HTTP error responses.
