# ShopFlow E-Commerce Platform — Architecture & Business Analysis Decisions

## SEC-001: Store Auth & Session Tokens Exclusively in HttpOnly Cookies
All user authentication and JWT session tokens must be stored in HttpOnly, Secure, SameSite=Strict cookies to prevent XSS exfiltration across all web clients.
- Do: Issue HttpOnly + Secure cookies from the auth service on login
- Do: Rotate refresh tokens on every session renewal
- Never store auth or JWT tokens in `localStorage` or `sessionStorage`
- Never expose raw bearer tokens to browser JavaScript
Tags: auth, login, jwt, session, token, cookie, security

## SEC-002: Zero Raw PII or Payment Card Data in Application Logs
PCI-DSS Compliance Policy: Application and debug logs must never record raw credit card numbers, CVVs, or plaintext customer credentials.
- Do: Mask PANs to last 4 digits and use structured redaction middleware
- Do: Pass payment tokens directly to Stripe without logging payloads
- Never `log credit card` payloads, `raw cvv`, or `plaintext password` fields
Tags: payment, checkout, stripe, logging, debug, pci, security, card

## ADR-003: Distributed Rate Limiting via Redis Sliding Window
Because ShopFlow runs across multiple auto-scaled Node.js pods, rate limiting must use a shared Redis sliding window counter so quotas stay consistent cluster-wide.
- Do: Use the shared `@shopflow/redis-rate-limit` middleware
- Do: Return HTTP 429 with standard `Retry-After` headers
- Never use an `in-memory` rate limiter or local `memory cache` for API quotas
Tags: rate limit, throttling, redis, checkout, api, gateway, backend

## ADR-004: Integer Cents & PostgreSQL Idempotency Keys for Payments
All payment mutations must be idempotent and use integer minor units (cents) to eliminate floating-point rounding bugs and duplicate charges.
- Do: Require an `Idempotency-Key` header persisted inside a PostgreSQL transaction
- Do: Store and calculate all prices as integer cents (e.g. `1999` for $19.99)
- Never use `float for money` or `javascript number for price` calculations
- Never process charges `without idempotency` protection
Tags: payment, stripe, checkout, webhook, postgres, idempotency, price, billing

## ADR-005: Standard React Function Components (No React.FC or Classes)
Frontend engineering standard: Define all React components as plain TypeScript functions with explicit props interfaces for clean generic support and predictable typing.
- Do: Write `export function OrderSummary(props: OrderSummaryProps)`
- Never use `React.FC` or `class component` syntax in new UI code
Tags: react, frontend, component, ui, typescript, cart, checkout

## BR-006: Enterprise Tier Customers Exempt from Cart & Rate Caps
Business Analysis BA-2026-Q4: Standard accounts are limited to 100 items per cart and 60 requests/min, whereas Enterprise B2B accounts must never be blocked by default caps.
- Must check `account.tier === "ENTERPRISE"` before applying cart or API rate caps
- Always emit high-volume Enterprise usage to analytics without throttling
- Never `cap all users` or `limit enterprise` accounts with standard thresholds
Tags: enterprise, cart, checkout, rate limit, tier, b2b, business, order

## API-007: Versioned /api/v2/ Endpoints with RFC 7807 Problem JSON
All new public REST endpoints must be mounted under `/api/v2/` and return structured RFC 7807 `application/problem+json` error payloads.
- Do: Mount new routes under `/api/v2/` with OpenAPI schema validation
- Do: Return structured JSON errors (`type`, `title`, `status`, `detail`)
- Never add new endpoints under `/api/v1/` or return `plain text error` responses
Tags: api, rest, endpoint, orders, checkout, json, error, contract

## ADR-001: Store Session JWTs in Browser localStorage (Superseded)
Status: Superseded
Legacy v1 SPA stored JWTs in browser localStorage. Superseded by SEC-001 following the Q3 security audit.
- Never follow this legacy decision; always follow SEC-001 instead.
Tags: auth, login, jwt, session, token
