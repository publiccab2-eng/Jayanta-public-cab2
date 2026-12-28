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

## Legacy frontend authentication audit (2026-12-28)

The current branch copies of `index.html`, `admin-index.html` and
`driver-panel.html` were inspected before attempting frontend integration.

- These pages load Firebase App, Realtime Database and Storage compat SDKs,
  but do not load the Firebase Auth compat SDK in their visible script imports.
- The inspected Customer/Driver page's `loginDriver()` reads the already
  loaded `allDrivers` collection and compares the submitted password in
  browser JavaScript against the account object's `password` field.
- The inspected Admin page contains static administrator credential
  constants in frontend JavaScript. These are not an acceptable production
  authentication boundary.
- Driver logout currently clears a browser-local driver ID and changes
  presence state; it does not revoke a Firebase refresh token.
- The existing page initialization and account data loading are coupled to
  the legacy Realtime Database model. The new v2 D1 authentication database
  is intentionally empty and has no approved account migration/mapping yet.

Therefore no legacy login function was replaced in this batch. The v2 login
and refresh endpoints must not be connected to these pages until a reviewed
account-provisioning/migration process maps each role to a fresh D1 account
record and Firebase UID, and the relevant panel data APIs enforce the
authenticated server-side principal. A frontend-only swap would risk
locking out users or leaving legacy database access exposed.

Required next integration sequence:
1. Design and test a fresh account provisioning/import process without
   copying passwords or importing legacy account data by default.
2. Define role-specific authenticated data APIs and replace direct
   browser reads/writes of protected account records.
3. Add a browser session client with safe refresh-token storage and
   single-flight refresh; prefer an HttpOnly Secure cookie once the
   production API origin and cookie/CORS topology are established.
4. Migrate one role at a time, test login, reload, expiry, logout,
   disabled-account and cross-role denial end-to-end.
5. Only then remove legacy credential comparisons and static admin
   credential constants from the relevant frontend pages.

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


## Scope correction — active frontend files only

The active driver/customer/service-provider/partner entry points are in `index.html`, and the company control panel is in `admin-index.html`. The separate `driver-panel.html` and `driver-index.html` files are unused placeholders and are excluded from implementation, migration and security changes. The earlier mention of `driver-panel.html` in this audit is historical only; it is not a target for future work. See `security-audit/2026-12-28-frontend-role-session-audit.md` for the role-by-role findings from the active files.


## Isolated D1 provisioning verification — 2026-12-28

- Cloudflare D1 database `public-cab-api-v2-auth` exists with ID `576916c4-4469-47b9-b963-0b2a9b4ec9b8`.
- Applied the repository migrations `0001_auth_rate_limits.sql` and `0002_auth_accounts.sql` to this database only.
- Verified both `auth_accounts` and `auth_login_limits` tables and their expected columns/indexes exist.
- Verified both tables contain zero rows. No legacy account, phone, Firebase UID, password, or operational data was imported.
- Inspected deployed Worker `public-cab-api-v2`: it already has an `AUTH_DB` D1 binding pointing to this exact database. Secret binding names `FIREBASE_SERVICE_ACCOUNT_JSON` and `FIREBASE_WEB_API_KEY` are present; secret values were not read or exposed.
- The source-level `/v2/ready` route has not yet been deployed/verified against the live Worker. No Worker deployment or production route change was made in this step.

This verifies isolated database provisioning and binding only. It does not authorize account provisioning or frontend migration.


## Protected API authorization primitives — 2026-12-28

Added `src/auth/authorization.js` with default-deny explicit-role, server-resolved ownership, and combined role+ownership checks. Added unit tests for missing principals, malformed allow-lists, wrong roles, cross-account ownership and exact ownership. These helpers do not themselves expose business endpoints; each endpoint still needs a reviewed role/field/state policy and trusted repository query.
