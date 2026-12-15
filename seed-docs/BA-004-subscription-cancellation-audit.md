# BA-004: Subscription Cancellation Audit Trail & Grace Period

- **Labels:** `ba-spec`
- **Status:** Accepted

## Business Requirements
When a customer cancels a paid subscription via a billing webhook or account action, Finance and Compliance require an immutable audit record and an accurate grace-period window until the end of the current billing cycle.

## Constraints & Acceptance Rules
- **MUST:** Write an `audit_events` record containing `actorId`, `action: "SUBSCRIPTION_CANCELLED"`, `subscriptionId`, and `correlationId` for every cancellation event.
- **MUST:** Set `status = "PENDING_CANCELLATION"` and populate `gracePeriodEndsAt` rather than immediately deleting or hard-revoking access before period end.
- **MUST NOT:** Log or store raw PII (customer email, IP address, auth tokens, or card PAN) inside `audit_events.metadata` or application logs.
- **MUST NOT:** Hard-delete subscription records on cancellation.
