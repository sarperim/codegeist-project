export interface DemoSeedPage {
  title: string;
  labels: string[];
  storageHtml: string;
  v2StorageHtml?: string;
  v2VersionMessage?: string;
}

export interface DemoSeedTicket {
  summary: string;
  labels: string[];
  descriptionMarkdown: string;
  scenario: string;
  demoPreset?: {
    kind: 'SPEC_DRIFT' | 'SHIPPED_DRIFT' | 'EXPIRED_WAIVER';
    targetSpecPrefix: string;
    expiredDaysAgo?: number;
    waiverReason?: string;
  };
}

export const DEMO_SEED_PAGES: DemoSeedPage[] = [
  {
    title: 'ADR-001: Legacy Prisma ORM Usage',
    labels: ['adr', 'deprecated'],
    storageHtml: `
      <p><strong>Status:</strong> Superseded by ADR-002</p>
      <h2>Context</h2>
      <p>Early prototypes used Prisma Client directly inside HTTP route handlers for subscription and billing queries.</p>
      <h2>Decision</h2>
      <ul>
        <li><strong>MUST:</strong> Use Prisma Client for PostgreSQL database queries. (Superseded)</li>
        <li><strong>MUST NOT:</strong> Write Drizzle repositories. (Superseded)</li>
      </ul>
      <p><em>Note: This decision is superseded by ADR-002: Database Access via Drizzle ORM Repositories.</em></p>
    `.trim(),
  },
  {
    title: 'ADR-002: Database Access via Drizzle ORM Repositories',
    labels: ['adr'],
    storageHtml: `
      <p><strong>Status:</strong> Accepted</p>
      <h2>Context</h2>
      <p>To keep bundle sizes predictable, enforce strict SQL typing, and centralize database access, all services are migrating from Prisma to Drizzle ORM.</p>
      <h2>Decision &amp; Constraints</h2>
      <ul>
        <li><strong>MUST:</strong> Route all PostgreSQL reads and writes through Drizzle ORM repository modules under src/db/repositories/.</li>
        <li><strong>MUST:</strong> Use parameterized Drizzle query builders for every subscription, webhook, and audit table operation.</li>
        <li><strong>MUST NOT:</strong> Import @prisma/client or instantiate Prisma Client anywhere in the codebase.</li>
        <li><strong>MUST NOT:</strong> Execute raw string-interpolated SQL queries inside HTTP handlers or controllers.</li>
      </ul>
    `.trim(),
  },
  {
    title: 'ADR-003: Webhook Endpoints Must Enforce HMAC & Idempotency',
    labels: ['adr'],
    storageHtml: `
      <p><strong>Status:</strong> Accepted</p>
      <h2>Context</h2>
      <p>External billing and subscription providers retry webhook deliveries whenever network timeouts occur. Unverified or non-idempotent webhook handlers risk spoofing and duplicate cancellations.</p>
      <h2>Decision &amp; Constraints</h2>
      <ul>
        <li><strong>MUST:</strong> Expose incoming provider webhooks as dedicated REST POST endpoints under /webhooks/* and verify the X-Signature-256 HMAC-SHA256 header using constant-time comparison before parsing events.</li>
        <li><strong>MUST:</strong> Require and persist the X-Idempotency-Key header (or event ID) so duplicate webhook deliveries return 200 OK without re-applying state transitions.</li>
        <li><strong>MUST NOT:</strong> Process a webhook payload or mutate subscription state before HMAC signature verification succeeds.</li>
        <li><strong>MUST NOT:</strong> Return 500 or throw unhandled errors on duplicate idempotent deliveries.</li>
      </ul>
    `.trim(),
  },
  {
    title: 'BA-004: Subscription Cancellation Audit Trail & Grace Period',
    labels: ['ba-spec'],
    storageHtml: `
      <p><strong>Status:</strong> Accepted</p>
      <h2>Business Requirements</h2>
      <p>When a customer cancels a paid subscription via a billing webhook or account action, Finance and Compliance require an immutable audit record and an accurate grace-period window until the end of the current billing cycle.</p>
      <h2>Constraints &amp; Acceptance Rules</h2>
      <ul>
        <li><strong>MUST:</strong> Write an audit_events record containing actorId, action "SUBSCRIPTION_CANCELLED", subscriptionId, and correlationId for every cancellation event.</li>
        <li><strong>MUST:</strong> Set status = "PENDING_CANCELLATION" and populate gracePeriodEndsAt rather than immediately deleting or hard-revoking access before period end.</li>
        <li><strong>MUST NOT:</strong> Log or store raw PII (customer email, IP address, auth tokens, or card PAN) inside audit_events.metadata or application logs.</li>
        <li><strong>MUST NOT:</strong> Hard-delete subscription records on cancellation.</li>
      </ul>
    `.trim(),
    v2VersionMessage: 'PM added 5-minute cancellation confirmation email requirement',
    v2StorageHtml: `
      <p><strong>Status:</strong> Accepted</p>
      <h2>Business Requirements</h2>
      <p>When a customer cancels a paid subscription via a billing webhook or account action, Finance and Compliance require an immutable audit record and an accurate grace-period window until the end of the current billing cycle.</p>
      <h2>Constraints &amp; Acceptance Rules</h2>
      <ul>
        <li><strong>MUST:</strong> Write an audit_events record containing actorId, action "SUBSCRIPTION_CANCELLED", subscriptionId, and correlationId for every cancellation event.</li>
        <li><strong>MUST:</strong> Set status = "PENDING_CANCELLATION" and populate gracePeriodEndsAt rather than immediately deleting or hard-revoking access before period end.</li>
        <li><strong>MUST:</strong> Send a cancellation confirmation email with the exact gracePeriodEndsAt timestamp within 5 minutes of cancellation.</li>
        <li><strong>MUST NOT:</strong> Log or store raw PII (customer email, IP address, auth tokens, or card PAN) inside audit_events.metadata or application logs.</li>
        <li><strong>MUST NOT:</strong> Hard-delete subscription records on cancellation.</li>
      </ul>
    `.trim(),
  },
  {
    title: 'ADR-005: API Errors Must Follow RFC 7807 Problem Details',
    labels: ['adr'],
    storageHtml: `
      <p><strong>Status:</strong> Accepted</p>
      <h2>Context</h2>
      <p>Clients and monitoring pipelines rely on uniform machine-readable error envelopes across all backend services.</p>
      <h2>Decision &amp; Constraints</h2>
      <ul>
        <li><strong>MUST:</strong> Return application/problem+json responses following RFC 7807 (type, title, status, detail, instance) for all 4xx and 5xx HTTP errors.</li>
        <li><strong>MUST NOT:</strong> Leak stack traces, database error messages, or internal secrets in HTTP error responses.</li>
      </ul>
    `.trim(),
    v2VersionMessage: 'Architect added correlationId tracing requirement for 5xx errors',
    v2StorageHtml: `
      <p><strong>Status:</strong> Accepted</p>
      <h2>Context</h2>
      <p>Clients and monitoring pipelines rely on uniform machine-readable error envelopes across all backend services.</p>
      <h2>Decision &amp; Constraints</h2>
      <ul>
        <li><strong>MUST:</strong> Return application/problem+json responses following RFC 7807 (type, title, status, detail, instance) for all 4xx and 5xx HTTP errors.</li>
        <li><strong>MUST:</strong> Include a unique correlationId extension field in every 5xx RFC 7807 Problem Details payload for distributed tracing.</li>
        <li><strong>MUST NOT:</strong> Leak stack traces, database error messages, or internal secrets in HTTP error responses.</li>
      </ul>
    `.trim(),
  },
  {
    title: 'ADR-006: Public Endpoints Must Use GraphQL Only',
    labels: ['adr'],
    storageHtml: `
      <p><strong>Status:</strong> Accepted</p>
      <h2>Context</h2>
      <p>To unify client SDK generation and schema introspection across web and mobile apps, the platform team standardized external endpoints on a single GraphQL gateway.</p>
      <h2>Decision &amp; Constraints</h2>
      <ul>
        <li><strong>MUST:</strong> Serve all newly added external endpoints through GraphQL mutations and queries on /graphql.</li>
        <li><strong>MUST NOT:</strong> Expose new REST endpoints on the public API gateway.</li>
      </ul>
    `.trim(),
  },
];

export const DEMO_SEED_TICKETS: DemoSeedTicket[] = [
  {
    summary: 'Process billing subscription cancellation webhooks with audit trail',
    labels: ['billing', 'subscriptions', 'webhook'],
    scenario: 'Multi-spec auto-link & MCP guardrails (ADR-002, ADR-003, BA-004)',
    descriptionMarkdown: `Process incoming billing provider subscription cancellation webhook deliveries in PostgreSQL.

- Verify HMAC-SHA256 signatures and handle duplicate retries with idempotency keys.
- Update subscription status and write an immutable cancellation audit event via PostgreSQL Drizzle repositories.
- Return RFC 7807 problem+json responses for invalid deliveries.`,
  },
  {
    summary: 'Expose public REST webhook gateway endpoint for GraphQL billing clients',
    labels: ['api-gateway', 'webhook', 'graphql', 'rest'],
    scenario: 'Live HIGH conflict highlighting (ADR-003 REST vs ADR-006 GraphQL)',
    descriptionMarkdown: `Expose a new public external REST POST webhook endpoint under \`/webhooks/billing\` on the public API gateway alongside GraphQL mutations and queries on \`/graphql\`.

- Incoming provider webhooks must verify \`X-Signature-256\` HMAC-SHA256 headers and enforce \`X-Idempotency-Key\` deduplication.
- Confirm whether external webhook endpoints are exempt from the GraphQL-only public API gateway standard.
- Return RFC 7807 \`application/problem+json\` error responses on 4xx/5xx failures.`,
  },
  {
    summary: 'Migrate legacy Prisma Client subscription queries to PostgreSQL Drizzle repositories',
    labels: ['database', 'prisma', 'drizzle', 'migration'],
    scenario: 'Superseded ADR warning & 1-click dismiss (ADR-001 -> ADR-002)',
    descriptionMarkdown: `Refactor legacy Prisma Client PostgreSQL queries inside subscription and billing HTTP route handlers to use typed Drizzle ORM repository modules under \`src/db/repositories/\`.

- Remove \`@prisma/client\` imports and raw SQL queries from HTTP controllers.
- Ensure all subscription, webhook, and audit table operations use parameterized Drizzle query builders.`,
  },
  {
    summary: 'Standardize 4xx and 5xx error responses with RFC 7807 Problem Details',
    labels: ['errors', 'rfc7807', 'problem-details'],
    scenario: 'RFC 7807 error envelope compliance (ADR-005)',
    descriptionMarkdown: `Return \`application/problem+json\` responses following RFC 7807 (\`type\`, \`title\`, \`status\`, \`detail\`, \`instance\`) for all 4xx and 5xx HTTP errors.

- Ensure clients and monitoring pipelines receive uniform machine-readable error envelopes.
- Never leak stack traces, database error messages, or internal secrets in error responses.`,
  },
  {
    summary: 'Add GraphQL schema introspection and RFC 7807 Problem Details for mobile SDK',
    labels: ['graphql', 'mobile', 'rfc7807'],
    scenario: 'GraphQL gateway & RFC 7807 compliance (ADR-006, ADR-005)',
    descriptionMarkdown: `Serve GraphQL queries and mutations on \`/graphql\` with schema introspection for web and mobile client SDKs.

- Format 4xx and 5xx \`application/problem+json\` Problem Details (\`type\`, \`title\`, \`status\`, \`detail\`, \`instance\`).
- Unify client SDK generation on the single GraphQL gateway.`,
  },
  {
    summary: 'Build idempotent payment provider webhook handler with HMAC-SHA256 verification',
    labels: ['webhook', 'security', 'billing'],
    scenario: 'Webhook HMAC & idempotency retry safety (ADR-003, ADR-005)',
    descriptionMarkdown: `Handle incoming billing provider webhook retries safely with \`X-Signature-256\` HMAC-SHA256 constant-time verification before parsing events.

- Persist \`X-Idempotency-Key\` so duplicate webhook deliveries return \`200 OK\` without returning 500 errors.
- Return RFC 7807 \`application/problem+json\` error responses on malformed payloads or invalid signatures.`,
  },
  {
    summary: 'Redact customer PII from subscription cancellation audit logs in PostgreSQL',
    labels: ['compliance', 'audit', 'privacy', 'subscriptions'],
    scenario: 'Non-PII compliance audit & Drizzle ORM (BA-004, ADR-002)',
    descriptionMarkdown: `Ensure Finance and Compliance \`audit_events\` records (\`actorId\`, \`action\`, \`subscriptionId\`, \`correlationId\`) are persisted via Drizzle ORM repositories under \`src/db/repositories/\`.

- Keep \`gracePeriodEndsAt\` and \`PENDING_CANCELLATION\` intact without hard-deleting subscriptions.
- Strip raw PII (customer email, IP address, auth tokens, card PAN) from \`audit_events.metadata\` and application logs.`,
  },
  {
    summary: 'Implement centralized error middleware with RFC 7807 Problem Details',
    labels: ['errors', 'rfc7807', 'observability', 'spec-drift'],
    scenario: 'Live Spec Drift (ADR-005 v1 → v2 requirement added)',
    demoPreset: {
      kind: 'SPEC_DRIFT',
      targetSpecPrefix: 'ADR-005:',
    },
    descriptionMarkdown: `Implement centralized error middleware returning \`application/problem+json\` RFC 7807 Problem Details (\`type\`, \`title\`, \`status\`, \`detail\`, \`instance\`) for all 4xx and 5xx HTTP errors.

- Ensure stack traces, database error messages, and internal secrets are never leaked in error responses.
- Keep machine-readable error envelopes consistent across backend services.`,
  },
  {
    summary: 'Ship subscription cancellation grace period and non-PII audit trail repository',
    labels: ['subscriptions', 'audit', 'drizzle', 'shipped-drift'],
    scenario: 'Live Shipped Feature Drift (Done + Verified vs BA-004 v1 → v2)',
    demoPreset: {
      kind: 'SHIPPED_DRIFT',
      targetSpecPrefix: 'BA-004:',
    },
    descriptionMarkdown: `Shipped subscription cancellation handler and Drizzle ORM audit repository under \`src/db/repositories/\`.

- Records \`audit_events\` (\`actorId\`, \`SUBSCRIPTION_CANCELLED\`, \`subscriptionId\`, \`correlationId\`) without storing raw PII.
- Sets \`status = "PENDING_CANCELLATION"\` and populates \`gracePeriodEndsAt\` without hard-deleting subscription records.`,
  },
  {
    summary: 'Implement subscription cancellation grace period notification flow',
    labels: ['subscriptions', 'grace-period', 'audit', 'spec-drift'],
    scenario: 'Live Spec Drift #2 (BA-004 v1 → v2 email requirement added)',
    demoPreset: {
      kind: 'SPEC_DRIFT',
      targetSpecPrefix: 'BA-004:',
    },
    descriptionMarkdown: `Implement subscription cancellation grace period handling and immutable \`audit_events\` persistence (\`actorId\`, \`SUBSCRIPTION_CANCELLED\`, \`subscriptionId\`, \`correlationId\`).

- Set \`status = "PENDING_CANCELLATION"\` and populate \`gracePeriodEndsAt\` without hard-deleting subscriptions.
- Ensure no raw PII (customer email, IP address, auth tokens, card PAN) is logged.`,
  },
  {
    summary: 'Ship centralized error middleware with RFC 7807 Problem Details',
    labels: ['errors', 'rfc7807', 'problem-details', 'shipped-drift'],
    scenario: 'Live Shipped Feature Drift #2 (Done + Verified vs ADR-005 v1 → v2)',
    demoPreset: {
      kind: 'SHIPPED_DRIFT',
      targetSpecPrefix: 'ADR-005:',
    },
    descriptionMarkdown: `Shipped centralized error middleware returning \`application/problem+json\` RFC 7807 Problem Details (\`type\`, \`title\`, \`status\`, \`detail\`, \`instance\`) for all 4xx and 5xx errors.

- Ensures clients and monitoring pipelines receive uniform machine-readable error envelopes without leaking stack traces or internal secrets.`,
  },
  {
    summary: 'Support legacy PostgreSQL analytics report query during Drizzle migration',
    labels: ['database', 'drizzle', 'reporting', 'expired-waiver'],
    scenario: 'Expired Rule Waiver #1 & Hotspot (ADR-002 expired 10d ago)',
    demoPreset: {
      kind: 'EXPIRED_WAIVER',
      targetSpecPrefix: 'ADR-002:',
      expiredDaysAgo: 10,
      waiverReason: 'Temporary exception for legacy quarterly analytics report SQL.',
    },
    descriptionMarkdown: `Maintain legacy quarterly analytics report PostgreSQL query while migrating subscription and audit table operations to typed Drizzle ORM repository modules under \`src/db/repositories/\`.

- Uses parameterized query builders for all new analytics report queries.`,
  },
  {
    summary: 'Support legacy PostgreSQL invoice export query during Drizzle migration',
    labels: ['database', 'drizzle', 'invoices', 'expired-waiver'],
    scenario: 'Expired Rule Waiver #2 & Hotspot (ADR-002 expired 4d ago)',
    demoPreset: {
      kind: 'EXPIRED_WAIVER',
      targetSpecPrefix: 'ADR-002:',
      expiredDaysAgo: 4,
      waiverReason: 'Temporary exception until finance export migrates to Drizzle.',
    },
    descriptionMarkdown: `Maintain legacy PostgreSQL invoice export query while migrating subscription and audit table operations to Drizzle ORM repositories under \`src/db/repositories/\`.

- Uses parameterized Drizzle query builders for new invoice export queries.`,
  },
];
