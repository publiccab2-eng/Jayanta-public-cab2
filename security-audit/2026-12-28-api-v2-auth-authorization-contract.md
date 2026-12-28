# Public Cab API v2 — Authentication and Authorization Contract (Draft)
Date: 2026-12-28
Branch: security-connection-audit-2026-12-28
Status: design contract only; not deployed and not yet connected to production clients.

## Non-negotiable constraints
- Firebase project: `public-service-11054`.
- Every role uses the existing phone-number + password experience. No Firebase Phone Auth, OTP, Firebase Email/Password, Gmail sign-in, or email verification.
- The API verifies credentials on the server and issues a Firebase custom token. The client exchanges it with Firebase Auth `signInWithCustomToken`.
- Never return password hashes, salts, private keys, service-account JSON, raw account records, or unrelated user data.
- Role, account identity, and permissions are determined server-side from the authoritative account record. Never trust role/accountId/panel supplied by the browser.
- Admin access must be explicitly provisioned by an authorized server-side process. No client-side admin credential constants or self-assigned admin role.
- Default deny. Every endpoint declares an allowed role, ownership scope, and permitted operation.
- Keep the production Worker/domain and existing Firebase data/rules unchanged until isolated implementation and tests pass and the user explicitly approves cutover.

## Authentication flow
1. Client sends `POST /v1/auth/login` over HTTPS with `phone`, `password`, and a fixed app/panel identifier such as `customer`, `driver`, `service-provider`, `partner`, `admin`, `applicant`, `society-owner`, `security-guard`, or `flat-member`.
2. Server normalizes the phone number to one canonical E.164 representation using the configured country context. Reject invalid or ambiguous numbers; do not silently create multiple formats.
3. Server resolves the unique phone identity using a server-only index. It loads only the account record needed for authentication, checks account status, panel/role eligibility, and password hash.
4. Password is verified server-side using a versioned password-hash format with per-account salt and a deliberately expensive KDF. New hashes should use Argon2id where a vetted compatible runtime/library is available; otherwise select a documented, tested PBKDF2-SHA256 profile supported by the Workers runtime. Do not invent compatibility with old hashes. Any legacy migration is an explicit verified migration step.
5. Failed login responses are generic (avoid disclosing whether phone exists, account is disabled, or password is wrong). Apply per-IP, per-phone-identity, and device/risk throttling, exponential backoff, abuse logging, and bounded request body sizes. Do not permanently lock accounts solely due to attacker-triggered failures.
6. On success, server resolves canonical Firebase UID and issues a Firebase custom token with minimal claims, e.g. `role`, `panel`, and a stable account reference. Do not put personal data or permission matrices into claims. The server-side authorization layer remains authoritative.
7. Client calls Firebase Auth `signInWithCustomToken` using the returned token. Firebase issues an ID token; clients send that ID token as `Authorization: Bearer <idToken>` to protected API routes.
8. Every protected API request verifies the Firebase ID token (signature, issuer/audience/project, expiry, revocation policy as applicable), then reloads or securely caches the authoritative account status and role. Validate the requested panel/role and resource ownership for that specific operation.
9. Client logout calls Firebase `signOut` and clears local UI state. Sensitive account compromise/admin revocation uses a server-side refresh-token revocation workflow; do not claim client sign-out alone revokes stolen refresh tokens.

## API envelope and errors
Success:
```json
{ "ok": true, "data": {}, "requestId": "opaque-correlation-id" }
```
Error:
```json
{ "ok": false, "error": { "code": "AUTH_INVALID_CREDENTIALS", "message": "Phone number or password is incorrect." }, "requestId": "opaque-correlation-id" }
```
Use stable machine codes, safe messages, no stack traces or backend/provider details. Set `Cache-Control: no-store` on auth, account, payment, and private-record responses. Validate Origin against configured trusted origins; CORS is not authentication. Require JSON content type, enforce body limits, and reject unsupported methods.

## Initial route contract

| Method and route | Purpose | Access |
|---|---|---|
| POST `/v1/auth/login` | Verify phone/password and issue Firebase custom token | Public, throttled; panel must be allow-listed |
| POST `/v1/auth/logout` | Record optional session/security event; client also signs out | Authenticated |
| GET `/v1/auth/me` | Return minimal current account identity, role, panel and status | Authenticated; own account only |
| POST `/v1/auth/password/change` | Verify current password and update own password | Authenticated; own account only |
| POST `/v1/admin/accounts/{accountId}/password-reset` | Admin-authorized reset/replacement workflow with audit record | Admin permission + explicit target scope |
| POST `/v1/admin/accounts/{accountId}/disable` | Disable account and revoke sessions where required | Admin permission + reason + audit |
| DELETE `/v1/admin/accounts/{accountId}` | Start guarded deletion workflow; never an unguarded direct delete | Admin permission + confirmation + idempotency |
| GET `/v1/health` | Non-sensitive service health only | Public; no config/secret disclosure |

The table is an initial contract, not a statement that these routes are implemented. Additional business routes are specified only after their source workflows and data ownership have been traced.

## Authorization model
- Use a server-maintained policy map: route → allowed roles → action → resource type → owner field → permitted state transitions.
- For every record read/write, derive the account ID from verified token and server-side account mapping. Compare it to the record owner or an explicit authorized assignment. Never accept a client-provided owner ID as proof.
- Admin operations require an active admin account, specific permission, reason where appropriate, and immutable audit metadata (actor UID, action, target, timestamp, request ID, outcome). Do not grant all admins every action by default.
- Driver access: own profile, own documents, assigned/eligible bookings, own wallet/history and own private earnings breakdown only.
- Customer access: own bookings, own support requests and customer-safe receipt fields only. Never return hidden per-kilometre company charges, driver earnings, commission, deductions or internal settlement details.
- Service Provider, Partner, Applicant, Society Owner, Security Guard and Flat Member access must be separately scoped to their own role and linked organization/property/flat records. Cross-role reads are denied unless a narrowly defined workflow explicitly requires them.
- Police/emergency requests are accepted only for the authenticated account itself. Admin notification payload includes only the required caller name, phone and role.
- Notification dispatch resolves recipient IDs and categories on the server; no client-supplied recipient list can bypass role/category/online eligibility.
- File access uses short-lived authorized streaming/download handlers or equivalent private signed access, never public URLs for sensitive files. Authorize exact file-to-account relation on every request.

## Firebase data and Security Rules boundary
- Admin SDK access from the Worker bypasses Firebase Security Rules. Therefore every Worker data operation must enforce equivalent or stronger checks in application code; Rules still need to deny unsafe direct client access.
- Before migrating clients, create and test new RTDB Rules and Storage Rules in an isolated Firebase project or isolated test namespace. Rules must default-deny and permit only narrowly scoped authenticated access.
- The long-term target is to route sensitive reads/writes through the API and reduce direct client database access. If any direct Firebase client access remains, it must be explicitly documented and proven safe by rules tests.
- Custom claims are useful for coarse role checks in Rules, but they do not replace record ownership checks. Claims are server-issued only.
- Do not apply guessed rules to the existing production database. The repository currently contains no verified rules source, and live deployed rules have not yet been inspected.

## Account identity, reset, and deletion
- Maintain one canonical phone identity index with uniqueness enforced transactionally on the server.
- Password reset is initiated only by an authorized admin workflow; require reason, target confirmation, rate limits, and audit trail. Never expose or retrieve the existing password.
- Account deletion is a multi-stage idempotent workflow: mark deletion pending, block new sessions/actions, enumerate only records owned by that account, remove/retain data according to legal/business retention policy, remove Firebase Auth identity and phone index, verify all stages, then mark complete. Preserve anti-replay/audit records where required. Roll back or keep a recoverable pending state on partial failure; never delete records based only on a broad phone-number match.
- Re-registration with the same phone is allowed only after deletion verification confirms the old identity index and Auth identity are released.

## Minimum tests before any production cutover
1. Valid phone/password succeeds and yields a custom token for the expected UID.
2. Wrong password, unknown phone, disabled account and wrong panel return indistinguishable safe auth failures.
3. A customer cannot request driver/admin panel claims; a driver cannot impersonate another driver; applicant/society roles cannot access unrelated role records.
4. Expired, malformed, revoked and wrong-project ID tokens are rejected.
5. Every route rejects missing auth, wrong role, wrong owner, wrong state transition and mass-assignment fields.
6. Admin reset, disable and deletion require permission and create audit events; deletion is idempotent and partial failures are recoverable.
7. RTDB/Storage Rules tests confirm default-deny behavior and prevent direct client bypass.
8. Rate limits, abuse logging, CORS, request size, no-store headers and safe error responses are tested.
9. Customer receipts omit internal fare fields; driver-only breakdown is inaccessible to customer and other drivers.
10. Existing production login, bookings, wallets, notifications and Society Gate remain untouched until the complete migration has passed staging tests.

## Official Firebase references reviewed
- Custom token creation and client exchange: https://firebase.google.com/docs/auth/admin/create-custom-tokens
- Client custom authentication flow: https://firebase.google.com/docs/auth/web/custom-auth
- ID token verification: https://firebase.google.com/docs/auth/admin/verify-id-tokens
- Custom claims: https://firebase.google.com/docs/auth/admin/custom-claims
- Rules and authentication: https://firebase.google.com/docs/rules/rules-and-auth

## Current implementation status
This document is a design contract only. No auth route has been enabled in Worker v2, no client has been migrated, and no production Firebase rules or data have been changed. Implementation requires verified schema and account-hash details from the isolated clean design, followed by automated tests.
