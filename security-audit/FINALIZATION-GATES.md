# Public Cab — finalization work gates

This document tracks the four integrated workstreams required before a safe handover. It is a status record, not a claim that implementation or deployment is complete.

## Workstream 1 — Authentication and authorization
- [x] Baseline audit script added for the three current HTML panels.
- [x] CI workflow added to report legacy security patterns.
- [ ] Replace browser-side password comparisons with server-issued Firebase Custom Tokens.
- [ ] Remove localStorage identity markers as proof of authentication.
- [ ] Enforce role, record ownership, and least-privilege access on every backend request.
- [ ] Verify password reset/change for every role.

## Workstream 2 — Firebase data and file security
- [ ] Inventory actual production Realtime Database and Storage rules without changing them.
- [ ] Map current data paths to customer, driver, service-provider, staff, and public scopes.
- [ ] Prepare tested RTDB and Storage rules against the verified schema.
- [ ] Verify private KYC, payment proof, recruitment, and employee documents.
- [ ] Test public website access is restricted to the dedicated public configuration path.

## Workstream 3 — Panel and business workflow integration
- [ ] Verify customer, driver, company, and service-provider workflows against the master requirements.
- [ ] Verify all company-managed links target the correct destination in every panel/app.
- [ ] Verify wallet, fare visibility, payment review, recruitment lifecycle, document assignment, and manual WhatsApp flows.
- [ ] Verify responsive behavior at phone, tablet, laptop, and desktop sizes.

## Workstream 4 — Android apps, release tests, and handover
- [x] Verify current Customer and Driver Android source revisions in `publiccab2-eng/publiccab-customer-android` (main commit `f9b31af52906469b01aef45a28dc06f9b31c560a`).
- [ ] Implement and test required WebView permissions, trusted-origin bridges, notifications, downloads, location, and native back behavior.
- [x] Build both Customer and Driver debug/release APKs and release AABs; GitHub Actions run `52268824695` passed both matrix jobs, including unit tests, signing verification, and artifact upload. Artifacts `18037119419` (Customer) and `18040210454` (Driver) are available until 2027-01-27.
- [ ] Run end-to-end role isolation and regression tests.
- [ ] Produce final source package, build artifacts, and deployment/handover notes.

## Newly verified Android build evidence (2026-12-28)\n- Customer and Driver Android source are in the separate private repository `publiccab2-eng/publiccab-customer-android`; both use Firebase project `public-service-11054`.\n- GitHub Actions run `52268824695` completed successfully for both matrix jobs. Unit tests, debug/release APK builds, release AAB generation, signature verification, and artifact upload all passed.\n- This verifies the Android build pipeline at that commit only; it does not certify live website configuration, runtime device behavior, Play Store publication, or the other Public Cab web/backend workstreams.\n\n## Current verified blockers
1. The inspected HTML files still use client-side password comparisons; Firebase Auth SDK and `signInWithCustomToken` were not found in those files.
2. The repository root did not contain `firebase.json`, `database.rules.json`, or `storage.rules` at the time of inspection.
3. No Firebase management connector is currently exposed in the connected tool list, so deployed Firebase rules and auth configuration cannot be read or safely changed from this session.
4. No build configuration or verified Android build output has yet been established from the repository inspection.

## Safety constraints
- Keep Firebase project `public-service-11054`; do not create a second Firebase project.
- Do not deploy new rules over production rules until current rules and data paths are inspected and a rollback plan is prepared.
- Do not place service-account credentials or signing secrets in source control or browser code.
- Do not activate paid billing or incur charges without explicit authorization.
- Do not use Cloudflare or Supabase as the Public Cab backend.
- Do not mark a workstream complete until source changes and the relevant tests/builds have passed.
