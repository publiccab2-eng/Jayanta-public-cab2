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



## Additional current-branch evidence: Service Provider, Manager, and Field Worker (2026-12-29)

Inspected the current branch source at commit `cbd72ef3c7d1fca0604267e6898a07f0debf0983`:

- `admin-index.html` lines 5692-5720: Service Provider registration writes directly to `serviceProviders/SRV_<phone>`, including a submitted `password`, business details, an inline base64 business photo, and Pending approval fields. The login handler searches the browser-loaded `allServices` collection and compares `s.phone` and `s.password` in the client. Suspended/Blocked/Deactivated and Pending/Unverified states are handled in the UI. This is not a trusted authentication boundary.
- `driver-panel.html` lines 6518-6551: the corresponding Service Provider flow follows the same direct-write and client-side comparison pattern, with a slightly different duplicate check and image-size limit. The two source copies are not identical; migrate only after defining one server-owned contract and testing both entry points.
- `admin-index.html` lines 5903-5944 and `driver-panel.html` lines 6734-6775: Manager / Field Worker registration writes to `partners/STFF_<phone>` or `partners/FW_<phone>`, stores submitted password and role in the record, and marks the record Active in the client-side write. Login searches browser-loaded `allPartners` and compares phone/password in the browser, then trusts the record's role for panel selection. There is no server-side role or registration approval evidence in these handlers.
- The partner form collects an email field, but the source's login contract uses phone/password. This does not authorize email sign-in or verification; the user-facing phone/password-only requirement remains binding.
- No separate Manager and Field Worker database nodes are proven by these handlers: both use the `partners` node with different key prefixes and a role field. A role-to-node map must therefore distinguish the record role server-side, not merely infer access from the requested role or client storage.
- Owner login in `admin-index.html` lines 4799-4823 still compares against browser-delivered `ADMIN_PHONE` and `ADMIN_PASS` constants and creates no Firebase Auth session. The Driver standalone copy has a similar owner-login handler at lines 5365-5389.

## Latest release-gate result for commit cbd72ef3

GitHub Actions run `52472080974` completed with failure. The Worker authentication unit-test job and Firebase Rules emulator-test job succeeded. The static security gate failed with 15 blockers:

- All three panels (`index.html`, `admin-index.html`, `driver-panel.html`) still lack Firebase Auth SDK loading and Firebase Custom Token sign-in.
- All three still fail the client-side plaintext password comparison check and legacy localStorage identity-marker check.
- `admin-index.html` and `driver-panel.html` still contain non-empty embedded company credentials.
- Company Recovery Code / Forgot Password flow is absent.
- The gate confirms the Firebase project IDs match `public-service-11054`, Customer Login-only UX is present, Driver Login + Registration UX is present, and the expected Firebase CLI/rules and Worker foundation files exist.

The gate is intentionally not weakened. These source findings do not establish a safe legacy password hash format or stable Firebase UID mapping. Do not create login endpoints, migrate credentials, or enable account access until those contracts and the role-specific eligibility rules are established. No production database, rules, accounts, panels, or deployed Workers were changed by this evidence update.

## Reconciliation pass: duplicate staff/service flows and applicant portal boundary (2026-12-29)

- Company Panel and Driver Panel both embed Service Provider registration/login. Company Panel writes SRV_<phone> to serviceProviders with submitted password and business photo data, marks Pending, and login scans browser-loaded allServices and compares password in browser. Driver Panel has a second implementation with different duplicate-check and validation. Replace both with one backend contract while preserving UI entry points and Pending approval.
- Company Panel Staff/Manager registration writes STFF_<phone> or FW_<phone> to partners, trusts currentPartnerRole, stores password, and marks Active immediately. Driver Panel's newer registration stores profile photo, optional GPS, Pending/approvalStatus Pending, Offline and other fields; role is reduced to worker or staff. The variants disagree on approval state and record shape. Use Pending as the safer target workflow, but do not overwrite existing records or infer role from key prefix alone.
- Partner login searches browser-loaded allPartners and compares phone/password in browser, then stores record ID and role in localStorage. These values are not authentication evidence.
- Company Panel loads full serviceProviders and partners collections into browser memory. This exposes account fields, including legacy password fields, and conflicts with private backend boundaries. Future APIs must return only fields needed by the authorized panel, never password material or unrelated role records.
- Customer job login reads/writes customers/{phone}; it can create a Customer record or set a password on an existing booking-created record with no password. Replace this unsafe first-use enrolment contract server-side without changing Customer Login-only UX.
- Public-Cab.Job.html uses Firebase Email/Password Auth with a phone-derived email alias and writes application records, including a base64 PDF, directly under recruitment/applications. Replace with phone/password custom-token auth and private owner-scoped documents; preserve Submit/Track and Pending lifecycle.
- PublicCab_SocietyGate.html is a portal selector embedding HTML in an iframe via srcdoc. The embedded Owner/Security/Resident content includes placeholder messaging that Firebase Auth is not connected. Portal selection and UI state are not authentication; no live production role mapping can be inferred from portal names.

### Required source-to-schema reconciliation before enabling any role

| Role / flow | Observed source node/key | Current client behavior | Safe target constraint |
|---|---|---|---|
| Customer | customers/{phone} | direct read/write; first-use password creation or assignment | preserve Login-only UX; server-owned enrolment and stable UID mapping |
| Driver | drivers/{DRV_<phone>} | browser collection scan/password compare; direct registration and profile writes | backend registration, Pending approval, identity policy |
| Service Provider | serviceProviders/{SRV_<phone>} | two panel copies; direct write and browser password compare | one server contract; Pending approval; private document metadata |
| Manager | partners/{STFF_<phone>} in observed staff form | client-selected role and immediate Active write in older handler; Pending in newer variant | explicit role allowlist and server-owned approval state |
| Field Worker | partners/{FW_<phone>} in observed staff form | same partner collection; role-specific key prefix | explicit worker role and server-owned approval state |
| Job Applicant | recruitment/applications/{pushId} | phone-derived email/password Firebase Auth; direct RTDB application/PDF | separate applicant identity mapping and private document access |
| Society Owner / Security / Resident | embedded srcdoc portal apps | shell selects portal; embedded content indicates auth not connected | separate audit; no live role mapping inferred from portal names |

This is a source evidence matrix, not an activated production mapping. It does not establish that phone is unique across role nodes, that key prefixes are globally collision-free, or that legacy password values are hashes. No live data, rules, account, deployed Worker, or app was modified.
## Current-branch eligibility policy reconciliation (2026-12-29)

Inspected the active login and registration handlers in the current branch. These are source observations only; they are not an authorization policy implementation.

- **Driver login** (driver-panel.html, loginDriver, around lines 5675-5725): the client rejects status exactly `Pending`, and invokes account restriction handling for `Suspended`, `Blocked`, and `Deactivated`. Other status values are not rejected by this handler. A successful login then directly updates the driver record to Offline, resets face-verification state, and stores the driver record ID in localStorage. The source does not establish a complete server-owned allowlist of sign-in statuses or a canonical approval field precedence. A backend policy must not simply accept every status other than those four without review.
- **Service Provider login** (admin-index.html, around lines 5692-5720; duplicate in driver-panel.html): `Suspended`, `Blocked`, and `Deactivated` invoke restriction handling; `Pending` and `Unverified` are denied with a verification-wait message. Other status values are not rejected by the visible handler. Registration writes both `status: "Pending"` and `approvalStatus: "Pending"` in one copy; the other copy has a slightly different record shape. No trusted backend status policy is present.
- **Manager / Field Worker login** (admin-index.html, around lines 5903-5944): login compares phone/password in the browser and trusts `found.role`; the shown handler does not perform a status check. The older registration handler writes `status: "Active"` directly from the client. The newer Driver Panel staff registration variant was previously observed writing Pending/approvalStatus Pending. This disagreement prevents treating client-written Active as proof of approval.
- **Registration and approval are not equivalent to authentication eligibility**: a registration handler setting a status is not proof that the status was reviewed or server-authorized. Do not create an eligibility adapter that auto-activates staff, treats missing status as Active, or infers approval from a key prefix.
- **Implementation decision**: keep the current role resolver fail-closed with an injected eligibility callback. Do not bind a production eligibility callback until Public Cab's authoritative approval/status fields and the intended legacy-account reconciliation for existing records are established. No production records or rules were read or changed in this pass.