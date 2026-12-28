# Public Cab API v2 authentication — current integration gate

## Implemented modules
- `src/auth/credentials.js`: Indian phone normalization, PBKDF2-SHA256 v1
  password verification, role allow-list and resolved-account validation.
- `src/auth/firebase-custom-token.js`: RS256 Firebase custom-token signing
  with Web Crypto and Identity Toolkit exchange.
- `src/auth/firebase-id-token.js`: Firebase ID-token signature/JWK and claim
  verification, including issuer, audience, expiry, issue time and auth time.
- `src/auth/login-service.js`: dependency-injected phone/password login,
  hashed phone/IP rate-limit keys, generic credential failures and custom
  token exchange.
- `src/auth/session-auth.js`: Firebase session verification and server-side
  account/role/auth-version binding.
- `src/auth/firebase-refresh-token.js`: Firebase Secure Token API refresh
  exchange with strict response validation and rotated-token handling.
- `src/auth/refresh-service.js`: refresh-token/IP hash throttling followed by
  fresh ID-token verification against current D1 account state.
- `src/auth/d1-account-repository.js`: exact phone or Firebase UID lookup
  against the isolated v2 D1 schema.
- `src/auth/d1-rate-limiter.js`: durable D1 phone/IP throttling with an
  eight-attempt threshold and timed lock.

## Isolated database schema
The SQL migrations in `migrations/` define a new authentication-only D1
store. They must be applied only to a newly created, isolated D1 database.
They must never be applied to the legacy production database or used to
import legacy records without a separately reviewed migration plan.

## Verified tests
The Node.js 22 GitHub Actions suite passed for the current login, session,
D1 mapping, Firebase refresh-exchange and HTTP route changes. See the branch
checks for the exact commit and run. These are automated tests only; they do
not establish production readiness or live Firebase/Cloudflare integration.

## Still blocked before enabling login routes
- The isolated D1 database has not yet been provisioned and migrations have
  not been applied or verified against a real D1 instance.
- The new Worker does not yet have an `AUTH_DB` binding.
- `FIREBASE_WEB_API_KEY` is not yet configured on the isolated Worker.
- Login, session and refresh HTTP routes now exist with route-level tests,
  exact website-origin CORS, streaming request-size limits and safe response
  mapping. The refresh route returns 429 when its hashed refresh-token/IP
  limiter is exhausted.
- The production website frontend has not yet been integrated with these v2
  routes. Existing frontend Firebase authentication must be separately
  audited and migrated role-by-role; do not mix old and new auth flows.
- End-to-end logout/revocation behavior and audit-event retention still need
  implementation and tests. Client-side token removal alone does not revoke a
  stolen Firebase refresh token; account-wide revocation must invalidate the
  current D1 authVersion and revoke Firebase refresh credentials through an
  authorized backend process.
- Synthetic integration tests must be completed before any user/account data
  is migrated or any production traffic is moved.

## Production safety boundary
The new v2 Worker remains isolated. Do not attach the production custom domain,
change DNS, disable the old Worker, modify legacy Firebase/Storage rules, or
delete/alter production accounts or records as part of this work. Any final
destructive cutover requires separate explicit authorization after successful
end-to-end validation.

## Required secrets and data handling
The service-account JSON and Firebase Web API key are Worker-side secrets/
configuration only. Never return them from an endpoint, log them, or place
them in frontend HTML/JavaScript. Rate-limit keys are SHA-256 digests; raw
phone numbers and IP addresses must not be stored in the limiter table.
