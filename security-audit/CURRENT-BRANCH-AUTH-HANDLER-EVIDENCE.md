# Current-branch authentication handler evidence

Audit date: 2026-12-29  
Repository: `publiccab2-eng/Jayanta-public-cab2`  
Branch: `fresh-firebase-auth-worker`  
Inspected source: current branch panel handlers and the fresh Worker authentication foundation.

This is a read-only source inspection. No production database, deployed Worker, live account, or production rule was changed.

## 1. Company login handler — `admin-index.html`

Verified handler: `verifyAdminLogin()`, around lines 4799–4823.

- Reads the phone and password directly from the Company login inputs.
- Compares both values against browser-delivered `ADMIN_PHONE` and `ADMIN_PASS` constants.
- A successful comparison only changes DOM visibility and CSS state; it does not create a Firebase Authentication session.
- `exitAdminPanel()` clears the fields and returns to the login modal; it does not sign out a Firebase Auth user.
- The source contains a hardcoded welcome-name string. User-facing brand and copy must be reviewed so the visible company identity remains Public Cab and confidential owner identity is not unnecessarily exposed.

Security consequence: the browser-side comparison is not a trusted authentication boundary. Removing the constants without replacing the handler with a verified server flow would lock out legitimate access and is not an acceptable fix.

## 2. Driver login handler — `driver-panel.html`

Verified handler: `loginDriver()`, around lines 5675–5725.

- Reads phone and password from the Driver login form.
- Searches the browser's `allDrivers` collection and compares `d.phone` and `d.password` in the client.
- Uses status checks for Pending, Suspended, Blocked and Deactivated accounts.
- On success, updates `drivers/{id}` from the browser with online/offline and face-verification metadata.
- Sets `currentDriverId` and persists `pc_driver_id` in localStorage.

Security consequence: neither the browser-side password comparison, cached `allDrivers` data, client-side RTDB update, nor localStorage ID proves identity. The existing fresh-login-offline and face-verification behavior is a business requirement to preserve, but the state transition must be authorized by the trusted backend after authentication.

## 3. Customer login handler — `index.html`

Verified handler: `pcSubmitJobLogin()`, around lines 10627–10710.

- Reads name, phone and password from the Customer login-only form.
- Reads `customers/{phone}` directly from RTDB.
- If no record exists, creates one through a client transaction and writes the submitted password into the record.
- If a record exists without a password, the handler can write the submitted password into that existing record.
- Compares stored password values in browser JavaScript.
- Removes password properties from a local object copy, but that does not undo the database read or protect the password-bearing RTDB record.
- Persists Customer identity and role markers in localStorage.

Security consequence: the current flow mixes login with first-use account creation and password assignment. It cannot be converted safely by simply replacing the final localStorage writes. The intended Customer first-use behavior and trusted registration/credential-enrolment policy must be explicitly defined before migration. Preserve the Customer Login-only UI unless the owner approves a product change.

## 4. Fresh Worker boundary

The current branch has reusable modules for:
- Firebase Custom Token signing;
- Firebase ID Token verification;
- fail-closed legacy account resolution;
- deny-by-default authorization middleware.

There is still no HTTP Worker entry point that safely connects these modules to the real account source. The resolver deliberately requires a server-owned role-to-node map, a trusted candidate reader and a role-specific eligibility policy. The current export assessment does not establish all those contracts or a safe password-verification format.

## 5. Implementation blockers that must not be guessed

1. **Runtime compatibility:** the approved trusted token-issuer runtime must be compatible with the owner's Firebase-only/free-tier requirement. Do not silently introduce a paid service or alternate backend.
2. **Role-source allowlist:** map every role to its exact authoritative node only after matching the current login/registration handlers to the current production schema. Do not infer roles from node names or phone collisions.
3. **Credential format:** establish whether each role's stored password is plaintext, hashed, transformed or absent. Do not implement a verifier based on assumptions and do not copy real credentials into tests or Git.
4. **Customer first-use enrolment:** decide the trusted server-side creation/credential-enrolment behavior that preserves the existing Login-only experience.
5. **Driver state mutation:** move the post-login offline/face-verification transition behind verified identity and ownership authorization.
6. **Company recovery:** no secure Recovery Code flow is present in the inspected Company login handler. Do not invent a master code, verifier, expiry or reset policy.

## 6. Safe next actions

- Implement and test synthetic-only contracts for explicit role-to-node resolution, phone normalization, duplicate/ambiguous account rejection, eligibility checks and password-verifier interfaces.
- Add negative tests for role spoofing, cross-role phone collisions, missing credentials, inactive accounts and duplicate mappings.
- Keep production panel flows, Firebase rules, account data and deployed Workers unchanged until the trusted runtime and credential contract are verified.
- Do not treat the current deny-all emulator rules as production-ready rules; they are a test baseline only.

## 7. Completion status

This commit records source evidence and boundaries only. It does not claim that login, registration, password storage, recovery, role isolation or production security has been fixed.

## Customer and Company Owner identity / UID reconciliation (2026-12-29)

Rechecked the live source handlers on the current branch and compared them with the sanitized RTDB export assessment.

- **Customer:** the handler uses the phone number as the RTDB child key (`customers/{phone}`), then creates a client-selected record with `id: phone`. This is a legacy database key, not evidence of a Firebase Authentication UID. The sanitized export showed Customer records without a password field in the inspected snapshot, while the source handler supports setting one in the browser. That mismatch means neither a password hash nor an existing Firebase UID can be assumed for Customers.
- **Company Owner:** `verifyAdminLogin()` compares against constants delivered to the browser and creates no Firebase Auth session. The inspected handler does not establish an RTDB owner record, Firebase UID, server-owned owner mapping, or recovery-code verifier. A hardcoded client constant must not be repurposed as a server credential.
- **UID policy:** Firebase custom-token signing is already implemented as an isolated primitive, but no trusted role/account adapter currently supplies a proven Firebase UID. Do not use the phone number, RTDB key, submitted role, or browser localStorage value as a Firebase UID or authorization claim. A server-owned UID mapping must be created/reconciled through an authorized identity-provisioning process before any login token is minted.
- **Customer first-use policy:** the current Login-only UX combines login with first-use enrolment and password assignment. Preserve the visible form, but move enrolment to a trusted endpoint only after an explicit policy is defined for booking-created records, name matching, phone ownership, duplicate records and credential establishment. Do not silently auto-enrol a caller merely because they know a phone number and name.
- **Company recovery policy:** no Recovery Code / Forgot Password flow is proven in the source. Do not generate or activate a universal code, guess an existing code, or expose a recovery endpoint without an owner-approved provisioning and recovery contract.

## Latest strict release-gate snapshot

GitHub Actions run `52475128298` for commit `2559b10037951b9d1af47426967d681785211d9b` reported Worker authentication unit tests successful; the Firebase Rules emulator job was still running when inspected. The static gate failed with 15 blockers: missing Firebase Auth SDK and Custom Token sign-in in all three panels; client-side plaintext password comparison and legacy localStorage identity markers in all three panels; embedded company credentials in Company and Driver panels; and missing Company Recovery Code / Forgot Password flow. Firebase project consistency (`public-service-11054`), Customer Login-only UI, Driver Login + Registration UI, and the fresh Worker foundation checks passed.

The gate remains strict and was not weakened. No live account, Firebase database/rules, deployed Worker, or production panel was changed in this reconciliation pass.