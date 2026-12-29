# Public Cab — Release Gate and Current Source Verification

Updated: 2026-12-28

## Scope
This is a source-only verification record for the Firebase-only migration. It does not certify production Firebase configuration, deployed rules, authentication, hosting, or Android builds.

## Main-branch files checked
- `index.html` — present; fetched from `main`; 3,413,991 characters.
- `admin-index.html` — present; fetched from `main`; 2,106,855 characters.
- `driver-panel.html` — present; fetched from `main`; 6,179,518 characters.
- `PublicCab_SocietyGate.html` — present; fetched from `main`; 6,876,805 characters.
- `monitoring-maintenance.html` — present; fetched from `main`; 24,112 characters.

The following expected Firebase deployment/config files were not found at repository root on `main`:
- `firebase.json`
- `database.rules.json`
- `storage.rules`
- `package.json`

This means this repository snapshot does not currently provide a reproducible Firebase CLI deployment/test configuration at those paths. It does not prove what is deployed in the Firebase Console.

## Authentication findings (confirmed by source inspection)
- No occurrence of `signInWithCustomToken` or `firebase.auth` was found in the three inspected HTML panels.
- `index.html` contains client-side driver, service-provider, and partner login checks comparing entered passwords to records loaded into browser memory.
- `admin-index.html` contains the same pattern for driver and service-provider login; partner login is also client-side.
- `driver-panel.html` contains client-side driver, service-provider, and partner password comparisons.
- Service-provider registration in `admin-index.html` writes a record containing the submitted `password` field to Realtime Database.
- Successful legacy login paths set role identifiers in localStorage. These local values are not proof of authenticated identity and must not authorize protected database access.

## Release blockers
1. A trusted Firebase-compatible token issuer must be implemented and deployed in an approved server environment. It must validate phone/password securely, rate-limit attempts, and issue Firebase custom tokens with role claims. No issuer is certified by this audit.
2. Firebase Authentication custom-token sign-in must be integrated into each applicable role flow; phone+password remains the requested user experience. Do not use OTP or email login.
3. RTDB and Storage rules must be obtained from the actual Firebase project, reviewed, tested in emulator, and only then proposed for controlled deployment. No production rules were read or changed by this source audit.
4. Password storage must be migrated away from plaintext/ browser-readable records. Do not delete or rewrite production account data without a tested migration and explicit cutover authorization.
5. Public website reads must be limited to an explicit public configuration path. Customer, driver, partner, staff, and company data must remain role/owner scoped.
6. Build automated tests for unauthenticated access, cross-role access, cross-user reads/writes, private file access, expired sessions, and revoked/suspended accounts.
7. Run responsive UI checks on phone/tablet/desktop and build/test both Android applications from their latest repository sources.
8. Verify all configured links and app downloads from the company panel resolve to the exact intended destination.

## Safe release sequence
- Keep current production Firebase project and user data intact.
- Implement migration in an isolated branch and test against a non-production Firebase emulator/project or isolated test data.
- Do not merge or deploy until security tests pass and the migration/cutover plan is reviewed.
- Never put service-account keys, custom-token signing secrets, or gateway credentials in HTML, repository files, logs, or chat.
- A freshly rebuilt Cloudflare Worker is the trusted API runtime only; Firebase project `public-service-11054` remains the only identity and application-data system of record. No D1, Supabase, R2, or reuse of legacy Worker code/secrets.
- Do not enable paid billing or incur charges without explicit authorization.

## Status
This document records verified source findings and release gates. It is not a statement that the authentication migration, Firebase rules, app builds, or final release are complete.
