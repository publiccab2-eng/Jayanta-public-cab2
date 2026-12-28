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
GitHub Actions run 6 for commit
`de73d0da5854efc4b500b7c8a91e68f769619cda` completed successfully.
The Node.js 22 authentication unit-test job passed, including the login
service failure-path tests. This verifies the unit-test suite only; it does
not establish production readiness or live Firebase/Cloudflare integration.

## Still blocked before enabling login routes
- The isolated D1 database has not yet been provisioned and migrations have
  not been applied or verified against a real D1 instance.
- The new Worker does not yet have an `AUTH_DB` binding.
- `FIREBASE_WEB_API_KEY` is not yet configured on the isolated Worker.
- No Worker login/session route wiring or route-level HTTP tests are present.
- CORS/origin policy, request size limits, trusted client-IP handling,
  safe response mapping, audit logging and refresh-token lifecycle need
  route-level implementation and tests.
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
