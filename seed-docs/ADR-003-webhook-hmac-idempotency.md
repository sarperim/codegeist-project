# ADR-003: Webhook Endpoints Must Enforce HMAC & Idempotency

- **Labels:** `adr`
- **Status:** Accepted

## Context
External billing and subscription providers retry webhook deliveries whenever network timeouts occur. Unverified or non-idempotent webhook handlers risk spoofing and duplicate cancellations.

## Decision & Constraints
- **MUST:** Expose incoming provider webhooks as dedicated REST `POST` endpoints under `/webhooks/*` and verify the `X-Signature-256` HMAC-SHA256 header using constant-time comparison before parsing events.
- **MUST:** Require and persist the `X-Idempotency-Key` header (or event ID) so duplicate webhook deliveries return `200 OK` without re-applying state transitions.
- **MUST NOT:** Process a webhook payload or mutate subscription state before HMAC signature verification succeeds.
- **MUST NOT:** Return `500` or throw unhandled errors on duplicate idempotent deliveries.
