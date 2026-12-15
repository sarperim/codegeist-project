# E-Commerce Platform — Architecture & Business Decisions

## SEC-001: Use HttpOnly Cookies for Auth & Session Tokens
All authentication and session tokens must be stored in HttpOnly, Secure, SameSite=Strict cookies to prevent XSS token exfiltration.
- Do: Store session and JWT tokens exclusively in HttpOnly + Secure cookies
- Do: Rotate refresh tokens on every authentication renewal
- Never store auth or session tokens in `localStorage` or `sessionStorage`
- Never expose raw bearer tokens to client-side JavaScript
Tags: auth, login, session, token, jwt, cookie, security

## ADR-002: Use Redis Sliding Window for API Rate Limiting
All public API endpoints must enforce distributed rate limiting using Redis sliding window counters so limits stay consistent across replicas.
- Do: Use shared Redis sliding window rate limiter middleware
- Do: Return HTTP 429 with Retry-After header when limit is exceeded
- Do not use `in-memory` per-instance rate limiters
- Avoid hardcoding rate limits inside controller logic
Tags: rate limit, checkout, api, redis, throttling, gateway, backend

## BR-003: Enterprise Tier Customers Are Exempt from Checkout & Order Caps
Business Analysis BA-2026-Q4: Standard accounts are capped at 100 items/order, whereas Enterprise tier accounts must never be blocked by order or rate caps.
- Must check `account.tier === "ENTERPRISE"` before enforcing order or rate caps
- Always log high-volume Enterprise orders to audit analytics without blocking
- Never `cap all users` or apply default cart limits to Enterprise accounts
Tags: enterprise, checkout, cart, order, limit, billing, payment, vip

## ADR-001: Store Session Tokens in Browser localStorage (Superseded)
Status: Superseded
Legacy v1 SPA architecture stored JWTs in localStorage. Superseded by SEC-001 due to XSS security audit findings.
- Never follow this legacy decision; refer to SEC-001 instead.
Tags: auth, login, session, token
