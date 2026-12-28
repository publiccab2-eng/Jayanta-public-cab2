# Public Cab Authentication Integration Plan

## Selected design

Use the existing Firebase project `public-service-11054` and a server-only authentication issuer. Keep the existing user experience: phone number + password for every role. Do not use Firebase Phone Auth, OTP, Gmail/email sign-in, or Firebase Email/Password sign-in.

The issuer validates credentials on the server, derives the role from the authoritative account record (never from request fields or browser storage), and mints a Firebase custom token with a minimal signed `role` custom claim. The client exchanges that custom token using Firebase Client SDK `signInWithCustomToken`, then obtains a Firebase ID token for API calls. Recruitment Worker verifies the ID token signature, issuer, audience, expiry, UID and signed role claim.

## Required security architecture

1. Phone/password requests are HTTPS-only, rate-limited by normalized phone and source, have bounded request bodies, generic failure responses, and short lockout/backoff for repeated failures.
2. Account lookup and password verification happen only server-side using a least-privilege service credential. Never expose account records, password material, service credentials, or custom tokens to logs.
3. Password storage must be a salted, slow password hash (Argon2id preferred; PBKDF2-HMAC-SHA-256 with a strong iteration count is an acceptable WebCrypto-compatible fallback). Never compare passwords in browser code or read plaintext password fields into client state.
4. Existing legacy plaintext password records must be handled by a controlled migration: on a successful login only, verify the legacy credential server-side, atomically replace it with a per-user salted password hash, and remove the plaintext field. Do not bulk-export, log, or copy passwords. Reject weak/invalid credentials and provide a secure password-change/reset path before retiring legacy verification.
5. Derive role and account status from the trusted record. Map only explicitly allowed roles: customer, driver, service_provider, and company staff/admin. For manager/worker subroles, map to the correct least-privilege company role and preserve fine-grained permissions in server-side authorization; never let a user choose their own role.
6. Mint short-lived Firebase custom tokens server-side with the existing Firebase project service account. Exchange client-side only through Firebase Auth custom-token sign-in. Never put service-account JSON/private keys in GitHub, frontend assets, or normal Worker variables; use encrypted platform secrets.
7. Add account revocation/disabled checks, session reauthentication for sensitive operations, audit events without credentials, and server-side ownership checks on every API.
8. Keep the recruitment Worker separate from public data. Public website reads only its explicitly public configuration path. Driver, customer, company and applicant data remain role/owner scoped.

## Existing source findings (branch audit)

- `index.html` initializes Firebase project `public-service-11054`.
- Driver login currently searches the client-loaded driver collection and compares `d.password` in browser JavaScript, then stores `pc_driver_id` in localStorage.
- Partner login currently compares `p.password` in browser JavaScript and stores partner ID/role in localStorage.
- Partner registration currently writes a plaintext `password` field to `partners/{id}`.
- These browser-side patterns are not an acceptable authentication boundary. A localStorage ID or role is not proof of identity.
- The inspected source did not establish a complete customer phone/password login contract or the authoritative account paths for every role. Those must be mapped from the exact live schema before changing any login or registration flow.

## Deployment blockers (must not be bypassed)

- A fresh Firebase service-account credential with the minimum required permissions must be provisioned and stored as a platform secret. It must never be committed to the repository or exposed to the browser.
- Confirm exact Realtime Database account paths, phone normalization, account status rules, manager/worker role mapping, and password reset policy for every role.
- Confirm the existing Firebase Auth tenant/project setup and verify that custom-token sign-in can be enabled without creating a second Firebase project.
- Implement migration and test against a non-production test account first. Verify successful login, wrong password, disabled account, brute-force throttling, hash migration, token expiry/revocation, and cross-role/cross-account access.
- Do not deploy, alter existing production login flows, or expose Recruitment APIs to browser clients until all gates pass.

## Acceptance criteria

- Same phone + password UX; no OTP, email login or email verification.
- Password never travels to Firebase Realtime Database client reads or appears in browser-loaded account objects.
- Only server-verified credentials can obtain a custom token.
- Role claims are derived from trusted account records.
- ID tokens are verified by each backend and ownership/role rules are enforced server-side.
- Legacy password conversion is per-login, atomic, audited and never logged.
- Existing Public Cab project, database and UI remain in place; no second Firebase project and no paid-only dependency.
