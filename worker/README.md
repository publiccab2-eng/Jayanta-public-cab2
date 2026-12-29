# Fresh Public Cab authentication Worker

This directory is the start of a new Worker implementation. It is intentionally separate from both deployed legacy Workers.

## Architecture constraints

- Firebase project `public-service-11054` remains the identity and application-data system of record for Authentication and Realtime Database. Firebase Storage is not activated and must not be used.
- The existing owner-authorized Supabase project is the designated private object-storage service for documents, KYC files, payment proofs, images, PDFs, and company-issued files. Preserve its existing project and bucket; do not create a replacement project.
- Cloudflare Worker is the trusted API runtime and the only path for privileged Supabase Storage operations. Firebase remains the identity source; the Worker must enforce Firebase identity, role, record ownership, and file-path authorization before every upload, download, or deletion.
- Do not introduce D1, Supabase Postgres as a second application database, Cloudflare R2, or another storage provider.
- Phone-number + password remains the user-facing login. No OTP, Gmail/email sign-in, or email verification is introduced.
- Firebase Custom Tokens are minted only on the Worker using a service-account private key held in a Cloudflare secret binding.
- Existing production Worker routes, Firebase rules, accounts, and records must remain unchanged until the replacement is tested and an explicit cutover is approved.

## Implemented in this initial source batch

`src/firebase-custom-token.js` contains a dependency-free RS256 custom-token signer for the Cloudflare Workers Web Crypto runtime. It validates UID, service-account identity, issue time, and reserved custom claims. The private key is supplied as a function argument by trusted Worker code and must originate from a Worker secret binding, never from request JSON or frontend code.

This module does not yet:
- verify phone/password credentials;
- read or migrate account records;
- assign authoritative role claims;
- implement login throttling, lockout, or recovery;
- verify Firebase ID tokens for protected API requests;
- expose any HTTP endpoint;
- configure or deploy a Worker;
- read or change production Firebase rules or data.

Those pieces must be added only after the current production account schema, UID mapping, password formats, role bindings, and deployed RTDB/Storage rules are inspected and documented. Never assume that an old Worker schema exists in the current production database.

## Required secret bindings (names only; never commit values)

The final Worker will need a fresh, owner-authorized service-account credential for `public-service-11054`, plus the project database URL and public Firebase Web API key. Secret values must be created/rotated for the fresh deployment and stored only as Cloudflare Worker secrets. Do not copy secret values from either legacy Worker. Do not send service-account JSON, private keys, recovery codes, or passwords through chat.

## Local tests

Run from this directory with Node.js 24 or later:

```sh
npm test
```

Tests use generated synthetic RSA keys only; no production credentials or Firebase project access are required.


## Newly provisioned Supabase project (2026-12-29)

- Project name: `Public Cab Private Storage`
- Project ref: `ylusaxhovoagccdoaymk`
- Region: `ap-south-1` (Mumbai)
- Project URL: `https://ylusaxhovoagccdoaymk.supabase.co`
- Initial status: `ACTIVE_HEALTHY`
- Organization: existing connected Public Cab organization; project creation quote was $0/month.
- Billing policy: keep this project on the Free plan for now. Do not add a payment method, upgrade the plan, enable paid add-ons, or incur charges. Monitor quota/usage and warn before limits are reached. Any future paid upgrade requires the owner's explicit approval.
- The project was newly created and contains no migrated application data. The `private-documents` bucket has now been created and verified: private (`public=false`), 10 MiB maximum per object, and PDF/JPEG/PNG/WebP MIME types only.
- A publishable browser key is not an authorization credential for private objects. Do not place any service-role key in GitHub or frontend code.

## Private Storage adapter status

`src/private-storage.js` now provides server-side adapter functions for private uploads, short-lived signed downloads (30–300 seconds), and authorized deletion. It restricts content types to PDF/JPEG/PNG/WebP, checks the file signature against the declared type, and enforces a 10 MiB application-level size ceiling. It does not expose HTTP routes and cannot independently determine Firebase roles or record ownership: every operation requires a trusted `authorizeFileAccess` callback, which must be implemented using verified Firebase identity and authoritative Firebase records before these functions are wired into a request handler. Browser-provided object paths must never be accepted.

The adapter expects `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` Worker bindings. Neither has been provisioned or tested in Cloudflare yet. The adapter unit tests use synthetic bytes and mocked fetch responses only; they do not prove live Supabase connectivity or Firebase ownership enforcement. Never commit or send the service-role value in chat. Firebase Storage remains unused. Store file metadata and ownership references in Firebase. Keep the bucket private and never expose unrestricted storage URLs. The bucket is already created and verified as documented above.


## Latest infrastructure audit (2026-12-29)

- Supabase Storage verification: `storage.objects` has row-level security enabled; there are currently no policies on that table. Keep this default-deny posture. Do not add browser-facing policies; the trusted Worker will use its server-only credential after Firebase identity, role, ownership, and record authorization.
- Cloudflare account inventory showed existing Workers named `public-cab-api` and `public-cab-api-v2`. The inspected `public-cab-api-v2` has a D1 binding named `AUTH_DB` and Firebase secret bindings, but no Supabase Storage secret binding. It is not the fresh Worker target for this branch. Do not overwrite, reconfigure, or deploy to either existing Worker as part of this fresh build.
- A separate fresh Worker deployment, fresh Firebase verification implementation, and server-side authorization callback are still pending. No production Worker was modified by this audit.
- GitHub Actions did not return a push workflow run for the latest inspected commits. Do not report CI as passing until a run is visible and its jobs succeed.
## Firebase ID-token verification (new source batch)

`src/firebase-id-token.js` verifies Firebase Authentication ID tokens for the fixed project `public-service-11054`. It checks the RS256 signature against Google's published Secure Token JWK set, refreshes keys on an unknown key ID, caches keys according to the response cache-control max-age (capped at one hour), and validates issuer, audience, subject/UID consistency, issue time, expiry, and authentication time. It returns a verified UID and claims snapshot; it does not assign roles or authorize application records.

`test/firebase-id-token.test.mjs` uses generated synthetic RSA keys and a mocked JWK endpoint. It covers valid signatures, issuer/audience/time/UID mismatches, tampering, malformed tokens, and unknown-key refresh. These are unit tests only; no production Firebase credentials or live Firebase account were used.

Important remaining boundary: no request handler currently consumes this verifier, and no role/ownership checks have been connected. Do not treat a verified Firebase UID alone as permission to read or mutate any Public Cab record. The next implementation step is to inspect and document the authoritative Firebase RTDB account/role schema and existing phone-password credential verification contract before creating a deny-by-default API middleware.
## CI findings and migration blockers (2026-12-29)

The first GitHub Actions run for commit `5f5642f026126d2020c6dc9ae08a0f824fa06507` completed with both jobs failing. The Worker unit-test job reported 16 passing tests and one failing expired-token case: the fixture's expiry was only one second behind the test clock, which is inside the verifier's intentionally allowed 60-second clock skew. The test fixture has been corrected to use an expiry 100 seconds in the past in commit `45d6e2ca39ef126ae27d82d7c5b3b4cd7b17727d`. A new successful run has not yet been observed.

The static security gate also failed, as expected for an incomplete migration. It detected that the current panel sources do not yet satisfy the fresh Firebase custom-token authentication baseline; company recovery-flow checks and Firebase CLI / Realtime Database / Storage rules files are also missing from the branch. These findings must not be silenced by weakening the checks or adding placeholder rules. The panel sources and actual Firebase configuration/schema must be reviewed and migrated deliberately.

The current GitHub branch does not contain `firebase.json`, `database.rules.json`, or `storage.rules`; no authoritative Realtime Database schema or phone/password credential-hash contract was located in the inspected source paths. Therefore no account lookup, password verification, role mapping, or ownership middleware has been guessed or implemented. Those operations remain blocked until the real Firebase schema and secure credential contract can be read from the authoritative project/configuration. Existing production data and deployed Workers remain untouched.


## Owner-provided Firebase production evidence (2026-12-29)

A read-only assessment of the owner's Realtime Database export and Rules screenshot is recorded in [`security-audit/firebase-production-schema-assessment.md`](../security-audit/firebase-production-schema-assessment.md). The screenshot shows root-level `.read: true` and `.write: true`; the export shows multiple account-like nodes and inconsistent account identifiers/fields, plus plaintext-looking password fields. No credential values or personal records are copied into source control. The assessment explicitly prohibits an immediate production rules change because it could break the live full-service apps, while requiring the eventual candidate design to be default-deny and role/ownership scoped. It also records the missing login-source and credential-format evidence needed before safe password verification can be implemented. Production Firebase, apps, data, rules, and deployed Workers remain unchanged.


## Deny-by-default authorization middleware foundation

`src/authorization-middleware.js` now provides a framework-neutral Worker authorization boundary. It requires three trusted dependencies: Firebase ID-token verification, authoritative account resolution by verified UID, and a server-managed permission policy. It rejects missing/invalid tokens, missing or ambiguous account mappings, unknown roles, inactive accounts, missing permission identifiers, and cross-owner access unless a server-defined route explicitly permits cross-owner evaluation and the permission policy grants it.

`test/authorization-middleware.test.mjs` adds synthetic tests for owner access, malformed/expired tokens, invalid mappings, suspended accounts, unknown roles, cross-owner denial, explicit policy denial, and attempts to spoof role/record identifiers in caller input.

Important boundary: this is a tested reusable middleware foundation only. It is not yet wired into an HTTP Worker entry point because this branch still has no authoritative account lookup adapter, verified credential contract, route handlers, or server-managed permission catalogue. No role-to-RTDB path mapping or production data schema has been guessed. No production Firebase rules, accounts, data, apps, or deployed Workers were changed.

## Push subscription HTTP boundary

`src/push-subscription-routes.js` exports `createPushSubscriptionHandler`, a framework-neutral
handler for `GET`, `POST`, and `DELETE /api/push/subscriptions`.

The handler requires the existing verified authorization middleware and a privileged
Firebase RTDB subscription store to be injected by a trusted server entrypoint. It
derives UID and role only from the verified authorization result, assigns read/write/
delete permission names in server code, validates request size and content type, and
uses no-store responses. Client-provided UID, role, database paths, and permission
names are never accepted as authority.

The route module is not itself a deployed Worker entrypoint. Do not expose it until a
trusted Worker entrypoint wires it to the production Firebase ID-token verifier,
authoritative UID-to-role mapping, permission policy, and Firebase RTDB Admin REST
adapter using server-only credentials. The existing RTDB deny-by-default rules must
remain unchanged; no browser-side write access to `pushSubscriptions` is permitted.

Automated route tests are in `test/push-subscription-routes.test.mjs`.


## Firebase-backed push subscription runtime composition

The latest source batch adds:

- `src/firebase-rtdb-rest.js`: server-only Firebase RTDB REST transport using a trusted access-token provider and ETag compare-and-swap transactions with bounded retries.
- `src/firebase-push-subscription-runtime.js`: composition of the RTDB transport, UID-scoped subscription store, Firebase ID-token verifier, authoritative account resolver, permission policy and subscription HTTP handler.
- `test/firebase-rtdb-rest.test.mjs` and `test/firebase-push-subscription-runtime.test.mjs`: mocked transport and synthetic identity integration tests.

The runtime factory requires `databaseUrl`, `getAccessToken`, `resolveAccount`, and `authorizePermission` to be supplied by trusted deployment code. It does not include or invent the Firebase service-account credential provider, authoritative account/UID resolver, role eligibility rules, or permission catalogue. Those are still blocked on the reviewed production identity contract and fresh secret provisioning.

No deployed Worker entrypoint, Cloudflare secret binding, production RTDB request, subscription write, or live push delivery was created by this source-only batch. The factory is a testable composition boundary, not a production deployment.
