# Verified Firebase and Frontend Credential Exposure Findings

Date: 2026-12-29
Repository: publiccab2-eng/Jayanta-public-cab2
Source branch reviewed: main
Audit branch: firebase-only-security-foundation

## Verified Firebase project alignment

The Firebase configuration blocks in all three current panel files were inspected directly:

- `index.html`: projectId `public-service-11054`
- `admin-index.html`: projectId `public-service-11054`
- `driver-panel.html`: projectId `public-service-11054`

The three files also use the matching `public-service-11054-default-rtdb.firebaseio.com` Realtime Database URL, Firebase Auth domain, storage bucket, sender ID and app ID. This verifies static source configuration alignment only; it does not prove which project is deployed or what live Firebase rules currently enforce.

## Verified role-specific entry points

- Customer: Login form `pcJobLoginForm` in `index.html`; no separate Customer registration form was found in the inspected source.
- Driver: Login and Registration forms `driverLoginForm` and `driverRegisterForm` in `driver-panel.html`.
- Company: Owner login inputs `adminLoginPhoneInput` and `adminLoginPassInput` in `admin-index.html`; no Recovery Code / Forgot Password form or flow was found.

These are UI/source observations, not proof of secure authentication.

## Critical frontend credential exposure

The current `main` source includes non-empty `ADMIN_PHONE` and `ADMIN_PASS` constants in both `admin-index.html` and `driver-panel.html`. These are browser-delivered source files. A user can inspect downloaded HTML/JavaScript, so these values cannot be treated as secrets or used as a secure authentication boundary.

Do not copy, repeat, or migrate these values into another file, branch, build artifact, or backend. The values are intentionally not reproduced in this report.

The security audit script now includes a static blocker for non-empty embedded `ADMIN_PHONE` / `ADMIN_PASS` constants in any of the three panels. This is a detection safeguard only; it does not remove the exposure from the production `main` branch.

## Required safe remediation sequence

1. Create and verify a trusted authentication issuer that meets the approved Firebase-only and free-tier constraints. Do not ship a placeholder or browser-side credential checker.
2. Confirm the existing Firebase Auth user/UID mapping and the current live RTDB/Storage schema and rules before changing access policy.
3. Move authentication to server-verified credentials and Firebase Custom Token sign-in, while preserving phone-number-and-password UX and each role's entry-point requirements.
4. Remove embedded company credentials from browser panels only as part of a tested migration that preserves authorized company access.
5. Implement the Company Recovery Code flow using a secure trusted verifier; never place the master Recovery Code in frontend source, Git, logs, or chat.
6. Test role isolation and account ownership with Firebase Emulator and representative test identities.
7. Only after verified tests and explicit cutover authorization should production rules, account state, or deployed files be changed.

## Current release status

The GitHub Actions run for commit `a3bc4b5df99416a98881d184c750ae6b753ab09e` failed with 17 blockers. The log showed missing Firebase Auth SDK and Custom Token sign-in in all three panels, browser-side password comparisons and legacy identity markers, missing Company Recovery flow, and missing Firebase deployment/rules/token-issuer foundation files.

The current work remains on the audit branch. No production HTML, live Firebase rules, user accounts, or database records were changed by this audit. The Firebase-only free-tier constraint remains a blocking architecture requirement for a trusted custom-token issuer; no paid plan or alternate backend has been enabled.

This report records source evidence and safe next steps. It does not certify the application as secure or release-ready.
