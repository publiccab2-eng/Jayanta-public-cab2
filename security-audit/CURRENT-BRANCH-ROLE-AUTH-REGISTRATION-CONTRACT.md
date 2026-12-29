# Current-branch role authentication and registration contract evidence

Date: 2026-12-29
Branch: `fresh-firebase-auth-worker`
Status: source evidence only; no production changes.

## Customer login contract — `index.html`

Inspected `pcSubmitJobLogin()` at approximately lines 10627–10710.

- The only Customer entry point is a login view; no separate Customer registration form is present.
- The handler reads `customers/{phone}` directly from Realtime Database.
- If no record exists, it implicitly creates a Customer record from the submitted name, phone and password.
- If an existing record has no password, the handler writes the submitted password into that record.
- Existing password comparisons occur in browser JavaScript.
- It removes password-like fields from a local user object, then writes role and identity markers to localStorage.
- The current behavior therefore combines Customer first-use enrollment and login. Replacing it with a conventional login-only endpoint without a carefully designed first-use enrollment policy would break existing UX. The new trusted API must preserve Login-only presentation and explicitly handle both existing and first-use cases without client-side password writes.

## Driver registration and login contract — `driver-panel.html`

Inspected `registerDriver()` and `loginDriver()` around lines 5536–5745.

Registration currently:
- Collects name, 10-digit phone, password, vehicle category, plate, model, state, driving licence number, optional referral code, profile photo, driving licence, ID proof and vehicle document.
- Uses the legacy record key `DRV_ + phone`.
- Reads `drivers/{driverId}` directly to check duplicates.
- Calls client-side identity reservation helpers for licence/vehicle uniqueness.
- Compresses the four documents in the browser and embeds data URLs in the record.
- Writes a record containing a password field, identity/document data, referral fields, and initial `Pending` / offline state directly to RTDB.
- Adds face-enrolment data before saving.
- Shows a Pending Verification screen after successful registration.

Login currently:
- Searches the browser-resident `allDrivers` collection and compares `phone` and `password` in JavaScript.
- Rejects Pending, Suspended, Blocked and Deactivated records.
- Sets the driver's initial state to Offline and requires face verification before normal online operation.
- Stores `pc_driver_id` in localStorage.

Migration requirements:
- Preserve Driver Login + Registration, all registration fields and the Pending approval lifecycle.
- Move identity uniqueness checks, document validation/storage, face-enrolment trust decisions, record creation and password handling to trusted server operations.
- The server must generate/own the record ID and initial Pending/Offline state; client-supplied status, role, counters, referral rewards or approval values are not authoritative.
- Do not expose KYC documents through public RTDB data URLs or public storage paths.
- Preserve the login transition to Offline and require server-authorized face verification before online availability.
- Do not assume the legacy password field is a secure hash.

## Company login contract — `admin-index.html`

Inspected `verifyAdminLogin()` around lines 4799–4823.

- Owner login is a phone + password form.
- The handler compares submitted values with browser-delivered constants.
- Successful login only toggles DOM visibility and CSS state; no Firebase Auth session is established.
- Logout only clears the form and toggles the UI.
- No Company Recovery Code / Forgot Password flow is present in this handler or the inspected login view.
- The existing Company login UI must be retained while authentication is replaced by a trusted server check and Firebase Custom Token sign-in. Recovery must be a separate protected server-side flow; the master Recovery Code must never be stored in frontend source, logs, URLs or Git.

## Cross-role and account mapping constraints

- Customer records in the supplied export snapshot were keyed differently from Driver records; Driver records used prefixed keys. The source currently expects `customers/{phone}` and `drivers/DRV_{phone}`, but these client assumptions must not become trusted UID mappings.
- The export snapshot and current frontend behavior differ for Customer password presence. Treat the export as a historical snapshot, not proof of current live state.
- A phone number may be present in more than one role. Role selection must be explicit and server-owned; never infer role from phone alone.
- No stable Firebase UID mapping has yet been verified for these legacy records.
- The current Worker has modular token, ID-token, account-resolver and credential-verification components, but no HTTP entrypoint or trusted RTDB adapter. Do not expose a login endpoint until the trusted data adapter, reviewed credential migration/rehash policy, rate limiting, UID mapping and role-specific eligibility rules exist.

## Security gate handling

The strict static gate's current blockers are genuine migration work, not a reason to weaken the audit:
- Firebase Auth SDK and `signInWithCustomToken()` are absent from all three panels.
- Client-side credential comparisons and legacy localStorage identity markers remain.
- Company Recovery Code / Forgot Password is absent.
- Non-empty embedded Company credentials remain in Company and Driver panel source.

Do not change the gate to accept placeholder strings, comments or unused SDK imports. It should pass only after real session migration and removal of the old trust paths.

## Safe next implementation sequence

1. Complete role-source evidence for Service Provider, Partner, Manager, Agent, Provider and Company staff from the actual current panel/workflow source.
2. Review current deployed Firebase rules, Auth UID metadata and live schema through owner-authorized read-only access; do not infer them from the export.
3. Define a secure credential migration/rehash process that never sends legacy plaintext passwords to clients and preserves account access.
4. Implement trusted RTDB adapters, login throttling, role-specific eligibility and UID mapping in an isolated test environment.
5. Add real HTTP endpoints and client Firebase Custom Token sign-in only after those contracts are verified.
6. Run emulator and regression tests before any production cutover.

No production Firebase data, rules, users, deployed Worker, or panel files were changed by this evidence update.


## Applicant / recruitment account flow — `Public-Cab.Job.html`

Inspected the current application submission and tracking handlers around source lines 128–161.

- The applicant UI asks for mobile number and password, but internally converts the phone to an email-like identifier and calls Firebase Email/Password `createUserWithEmailAndPassword()` / `signInWithEmailAndPassword()`.
- Application submission writes directly to `recruitment/applications`, including applicant UID and a base64 PDF in the database record.
- Applicant tracking queries the application collection by applicant UID and renders the latest application status and company letter.
- This conflicts with the system-wide phone + password only authentication requirement: the hidden email alias must not remain the authentication mechanism.
- It also places private applicant PDF and company letter data in a directly accessed RTDB record. This must be moved to the trusted private-document flow with applicant ownership checks and short-lived authorized downloads.
- Preserve the visible Applicant Login / Submit / Track experience, Pending review lifecycle, and exact applicant-only document access. Do not break the Job Application URL or merge recruitment records with unrelated Customer/Driver account records.
- Applicant authentication must be integrated into the approved role model using a server-issued Firebase Custom Token, with a stable UID mapping and no email/OTP sign-in. Existing applicant accounts and application ownership must be reconciled before migration; do not create duplicate identities or expose application records to other applicants.

