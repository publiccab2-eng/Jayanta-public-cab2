# Driver registration source evidence and migration boundary

Audit date: 2026-12-29  
Repository: `publiccab2-eng/Jayanta-public-cab2`  
Branch: `fresh-firebase-auth-worker`

Read-only source inspection of `registerDriver()` in `driver-panel.html`. No production records, rules, deployed Worker, or panel source was changed.

## Verified registration behavior

The handler currently:

1. Reads name, phone, password, vehicle category, registration number, model, state, driving-license number and referral code from the browser form.
2. Requires four documents: profile photo, driving license, ID proof and vehicle document.
3. Constructs the legacy key as `DRV_` + phone.
4. Reads `drivers/{driverId}` from RTDB directly to check for an existing registration.
5. Reserves a driver identity using `pcReserveDriverIdentity()`, including license and vehicle uniqueness checks.
6. Compresses selected documents in the browser and embeds their data URLs into the registration record.
7. Constructs a record with `id`, `name`, `phone`, plaintext-looking `password`, category, vehicle and license fields, referral fields, document data URLs, Pending status and initial offline state.
8. Calls the face-enrolment helper and writes the complete record directly to `drivers/{driverId}`.
9. Displays Pending Verification and moves the user to the pending screen.

## Security and compatibility implications

- The browser currently chooses the driver record key and writes the record directly. Neither is an authorization boundary.
- The submitted password is included in the browser-created record. No secure password hash or verifier contract is established by this handler.
- Identity reservation, uniqueness checks, face-enrolment output and document upload are client-orchestrated. Their integrity must be re-established server-side before this write path is replaced.
- Registration status starts as Pending. Preserve the Pending review lifecycle and prevent online access until Public Cab approves the account.
- The current document representation is base64 data in RTDB. The fresh private-storage design must not silently copy this data into public URLs or expose it. A migration requires per-file ownership metadata and verified upload/download authorization.
- Do not delete or rewrite existing driver records as part of this source migration.

## Required trusted registration contract

Before replacing the handler, the backend contract must explicitly define and test:

1. Phone normalization and uniqueness within the Driver role.
2. Atomic reservation of phone, driving-license and vehicle identifiers, including collision/replay behavior.
3. Password enrolment and storage using a verified password-hash algorithm and parameters; no plaintext persistence or return.
4. Server-owned assignment of the record ID, role, Pending status and initial Offline state.
5. Document type, size and signature validation, private object paths and exact driver ownership.
6. Face-enrolment integrity and replay prevention, without trusting browser-supplied verification flags.
7. Referral-code validation and accounting rules.
8. Idempotent submission/retry behavior and cleanup of abandoned reservations or uploads.
9. Audit records that never contain passwords, recovery codes, document bytes or private keys.

## Current implementation decision

Do not replace `registerDriver()` with a placeholder API call. Do not remove the existing handler or its registration UI until the complete trusted registration endpoint and private-document path have been implemented and tested against synthetic accounts. Production registration must remain unchanged during this preparation stage.
