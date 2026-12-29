# Public Cab — deployed Worker read-only review

Review date: 2026-12-29
Repository: publiccab2-eng/Jayanta-public-cab2
Audit branch: firebase-only-security-foundation

## Scope and safety

This review inspected deployed Worker source and metadata through read-only Cloudflare API calls. It did not retrieve secret values, change bindings, publish a Worker, change routes/domains, or modify Firebase data/rules.

## Existing deployed Worker: public-cab-api

- Deployed version is active at 100% traffic and is associated with the custom domain `api.publiccab.online`.
- Source contains authentication endpoints including `/api/auth/login`, `/api/auth/admin-login`, logout, password reset request/completion, and password change.
- Source includes service-account JWT signing, Firebase custom-token session issuance through the Identity Toolkit endpoint, Firebase Realtime Database REST access, PBKDF2 password verification, login throttling/lockout, account-status checks, and role claims.
- The legacy Worker source includes Supabase Storage integration. The owner has already selected an existing Supabase project/private bucket for file storage; the new implementation must use that existing project through freshly verified secret bindings, not blindly reuse legacy secret values.
- This is evidence that a legacy token-issuing Worker exists, not evidence that the current panel HTML uses it. The three current panels still have no Firebase Auth SDK or `signInWithCustomToken` integration.
- The Worker is not accepted as the fresh rebuild target. Do not copy its implementation or reuse its old secrets/configuration. It may be consulted only as read-only evidence of the prior API surface and legacy data shape.

## Second deployed Worker: public-cab-api-v2

- Deployed on 2026-12-28; its workers.dev endpoint is disabled.
- It has a D1 binding named `AUTH_DB`, plus Firebase service-account JSON, Firebase Web API key, bootstrap, and recovery secret bindings.
- Its current source implements only a `GET /health` credential-shape/project check. All other requests return HTTP 503 with an API-not-enabled response.
- It therefore does not currently provide a working login, token-issuance, recovery, or application API.
- The D1 dependency conflicts with the intended Firebase-only data-store target and must not be used as the production authentication database without an explicit architecture change.

## Firebase identity and panel source status

The current panel source blobs on this audit branch are the same as the latest main-branch panel blobs reviewed:
- `index.html`: project `public-service-11054`; no Firebase Auth SDK/custom-token sign-in; client-side password comparisons and localStorage identity markers remain.
- `admin-index.html`: project `public-service-11054`; no Firebase Auth SDK/custom-token sign-in; client-side password comparisons and embedded company credential constants remain.
- `driver-panel.html`: project `public-service-11054`; no Firebase Auth SDK/custom-token sign-in; client-side password comparisons and embedded company credential constants remain.

The prior Worker uses a separate auth data model with paths such as `phoneIndex/{phone}`, `identities/{uid}`, `roleBindings/{uid}`, and `profiles/{uid}`. These paths are source observations only; they are not proof that the current Firebase production database contains those records or that the legacy panel records have been safely mapped to them.

## Latest CI result at the resume checkpoint

GitHub Actions run `52461453028`, commit `2970cffd09a97f6d32c2896f15330c94c9c449bc`, branch `firebase-only-security-foundation`, completed with failure on 2026-12-29. The strict audit reported 16 blockers:
- Missing Firebase Auth SDK, custom-token sign-in, and removal of client-side password comparison in each of the three panels (9).
- Embedded company credential constants in Company and Driver panels (2).
- Missing Company Recovery Code / Forgot Password flow (1).
- Missing repository files `firebase.json`, `database.rules.json`, `storage.rules`, and `functions/index.js` (4).

The workflow did verify that all three panel Firebase configurations statically target `public-service-11054`, the Customer Login entry point exists, Customer self-registration is absent, and Driver Login/Registration entry points exist.

## Next safe implementation gate

1. Build a genuinely fresh Worker source package in the repository, with no D1 or Supabase Postgres dependency and no copied legacy implementation; integrate only the already-authorized Supabase private Storage service through newly verified secret bindings and strict Worker-side authorization.
2. Keep all signing credentials and recovery secrets in the new Worker secret bindings; never commit or expose their values.
3. Map existing account records to the new phone/password identity model using a read-only, privacy-safe schema inspection before writing any migration.
4. Integrate the three panel login flows with the new Worker and Firebase Custom Token sign-in while preserving role-specific UX and existing account UIDs.
5. Prepare RTDB and Storage rules only after the live rules and production data schema have been exported and reviewed. Do not deploy guessed rules.
6. Keep the existing Worker, current Firebase rules, accounts, and production records unchanged until staging tests pass and the owner explicitly authorizes cutover.

No production Worker, Firebase configuration, rules, account, or data was changed in this review.
