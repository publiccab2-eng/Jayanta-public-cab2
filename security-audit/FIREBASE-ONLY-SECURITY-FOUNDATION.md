# Public Cab Firebase-only security foundation

Status: planning and source-audit gate only. This file does not claim that Firebase Authentication, database rules, storage rules, or a token issuer have been deployed.

## Fixed project decisions

- Firebase project: `public-service-11054`.
- Firebase project `public-service-11054` remains the identity and application-data system of record for Authentication and Realtime Database. Firebase Storage is not activated in the current Spark/free project and must be treated as unavailable.
- A freshly rebuilt Cloudflare Worker may be used only as the trusted API runtime for credential verification, custom-token issuance, and authorized server operations. Do not reuse either deployed legacy Worker implementation or its secrets.
- Do not introduce D1, Supabase Postgres as a second application database, or R2. Use the owner's existing Supabase Storage project for private files through the trusted Worker, after verifying current project/bucket access and free-tier limits. Start within Firebase Spark/free, Supabase Free, and Cloudflare Workers Free limits; never enable paid billing or services without explicit owner authorization.
- Preserve all existing production accounts and records. No destructive migration, credential reset, or live rules replacement without a reviewed migration and explicit authorization.
- Login UX remains phone number + password for each role; no phone OTP, Gmail/email sign-in, or email verification.

## Verified source-audit findings on main (2026-12-28)

- `index.html` contains client-side password comparisons for Driver, Service Provider, and Partner accounts against records loaded into the browser.
- `admin-index.html` contains client-side password comparisons for Driver, Service Provider, and Partner accounts. The company-panel login implementation must be replaced with a server-verified session; no browser credential is an authorization boundary.
- `driver-panel.html` contains client-side password comparisons for Driver, Service Provider, and Partner accounts.
- The inspected HTML files use Firebase App/Realtime Database/Storage compat libraries, but the inspected login flows do not establish Firebase Auth sessions using `signInWithCustomToken`.
- No Firebase CLI configuration or deployable RTDB/Storage rules file was found in the inspected main-branch project files during this audit. This does not establish what rules are currently deployed in the Firebase Console.
- Whole-collection reads and browser-side filtering appear in the inspected frontends. These must not be treated as access control.

## Required target design

1. A trusted credential verifier accepts phone + password, applies rate limits and account status checks, and mints a Firebase Custom Token with authoritative UID and role claims.
2. The client signs in using Firebase Auth `signInWithCustomToken`; localStorage flags or IDs are never accepted as proof of identity.
3. RTDB rules enforce authenticated role and record ownership for every path. Public website reads are limited to a dedicated public configuration path.
4. Storage rules enforce role/owner-scoped access to private KYC, payment proofs, recruitment documents, and other files. No public download URLs for private records.
5. Server-side privileged operations validate Firebase ID tokens and role/ownership; no client-supplied role is trusted.
6. Password reset/change is implemented through a verified, rate-limited process and audited for every role.
7. Uploads are not marked complete until Storage confirms success and the corresponding metadata record is persisted. Retry and integrity checks are required.
8. App and panel builds are tested across mobile and desktop viewports; role-isolation tests attempt cross-account reads and writes.

## Blocking platform gate: phone + password with Firebase Auth

Firebase's client SDK does not provide a native phone-number-and-password sign-in provider. The required no-OTP UX therefore needs a trusted credential verifier and server-side Firebase Custom Token minting. A service-account private key must never be placed in browser code, committed to Git, or sent in chat.

Use a freshly rebuilt Cloudflare Worker as the trusted runtime, within its Free-tier limits. Firebase project `public-service-11054` remains the identity and application-data system of record for Authentication and Realtime Database. Firebase Storage is not activated. Use the already-existing Supabase project only for private object storage (not as a second application database), and verify its project access, existing private bucket, and free-tier limits before implementation. Do not deploy Firebase Cloud Functions, enable Blaze, create new paid resources, or incur paid service. If any required workload exceeds free limits, stop and present the exact limitation rather than silently enabling billing or weakening authentication.

## Migration and release gates

- Inventory existing users, password storage format, UID/record mappings, account status, and deployed RTDB/Storage rules without exposing secrets.
- Establish a tested identity-link mapping before changing any login flow.
- Prepare rules in a staging/test project or emulator and run positive and negative role-isolation tests.
- Never lock out current users by replacing live rules or login pages before migration readiness is proven.
- Keep rollback steps and a non-destructive backup/export plan.
- Deploy only after source review, security tests, build checks, and explicit release authorization.

## Not done / not claimed

- No Firebase Console settings or deployed rules have been inspected or changed by this repository commit.
- No custom-token issuer is deployed.
- No frontend authentication migration is complete.
- No production data has been migrated, deleted, or modified.
- No Firebase billing plan has been changed.


## Supabase billing and quota policy

Keep the newly provisioned Supabase project on the Free plan for now. Do not add a payment method, upgrade plans, enable paid add-ons, or incur charges. Check current quota/usage before designing file workflows and warn the owner before any Free-tier limit is reached. A future paid upgrade may be considered only after the owner explicitly approves it. Never auto-upgrade.
