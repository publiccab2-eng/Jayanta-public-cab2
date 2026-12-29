# Public Cab authentication path inventory

Status: read-only source audit; no production authentication, account, Firebase, or UI changes were made.

Audit target: `main` branch of `publiccab2-eng/Jayanta-public-cab2`, inspected 2026-12-29.
Firebase target recorded by the security foundation: `public-service-11054`.

## 1. Required user experience (preserve)

- Driver: Login and Registration.
- Customer: Login screen only; no separate Customer Registration screen/button. The current first-time login handler implicitly creates a Customer record, so this behavior must be deliberately reviewed and preserved or changed only with explicit product approval.
- Company Panel: Login plus Forgot Password / Recovery Code.
- All roles retain phone-number + password. No phone OTP, Gmail/email login, or email verification.
- Admin recovery uses the owner's 11-digit master Recovery Code only through a protected recovery flow. Never put the code in source control, frontend HTML/JS, logs, chat, or a URL.

## 2. Observed source paths on main

### Company / Owner login — `admin-index.html`
- UI: `#adminLoginModal`, phone and password fields, `verifyAdminLogin()`.
- Source location: approximately lines 2818-2865 (UI), 4799-4823 (handler).
- The handler compares entered values directly with `ADMIN_PHONE` and `ADMIN_PASS` in browser JavaScript.
- Successful login only toggles DOM visibility and a body CSS class; it does not establish a Firebase Auth session.
- Logout clears the visible fields and returns to the modal. It is not a Firebase Auth sign-out.
- No Forgot Password / Recovery Code controls or trusted recovery request were found in this login block.

### Driver login and registration — `driver-panel.html`
- UI: `#driverLoginForm` and `#driverRegisterForm`; both Login and New Registration tabs are present.
- Source location: approximately lines 2946-3022 (UI), 5536 onward (registration), 5675 onward (login).
- Login looks up `allDrivers` in browser memory and compares `d.phone` and `d.password` in the client.
- After that comparison, the client writes online/face-verification/login metadata to `drivers/{id}`; this is not a trusted authentication boundary.
- Registration accepts a password and must be moved to a trusted registration operation without returning/storing plaintext password fields.
- The source also includes an owner-login modal in this combined HTML file; it is hidden in the standalone Driver experience. Do not accidentally expose Company login/recovery UI in the Driver role.

### Customer login — `index.html`
- UI: `#jobLoginView` / `#pcJobLoginForm`; there is no separate Customer Registration form/button in the inspected login view.
- Source location: approximately lines 2180-2192 (UI), 10627 onward (handler).
- First-time use implicitly creates `customers/{phone}` from the Login handler; this is account creation embedded in Login, not a separate registration screen.
- Existing customer records are read and the name/password are compared in browser code. In the first-time path, the entered password is written to the Customer record.
- The handler then stores localStorage identity markers such as `pc_auth_user`, `pc_auth_role`, and `pc_customer_logged_in`.
- `pcIsLoggedIn()` trusts those browser storage markers; `pcAuthRole()` reads the role from localStorage or the cached user object. These are navigation hints only and must never authorize private data.
- Preserve the Login-only screen distinction; do not add a separate Customer Registration tab as part of the security migration unless explicitly requested.

## 3. Cross-panel security findings

- The three main HTML files do not establish Firebase Auth sessions with `signInWithCustomToken()` in the inspected flows.
- Browser-side password comparisons and password-bearing records are not secure authentication.
- localStorage/sessionStorage role, ID, and login flags are forgeable and cannot prove identity.
- Broad RTDB reads followed by browser-side filtering cannot provide record-level privacy.
- Company, Driver, Customer, Service Provider, and Partner roles require server-verified identity and explicit ownership/permission checks.
- Do not replace live RTDB or Storage rules until deployed rules, actual data schema, UID mapping, backup, and rollback are inspected.

## 4. Recovery Code target design (not implemented)

1. Keep the normal Company login screen as the default.
2. Add a clearly labelled Forgot Password / Recovery Code entry point only within the Company login flow.
3. Recovery form accepts the master Recovery Code and the new owner phone number and password. Never echo or log the Recovery Code.
4. Validate the code only in a trusted server environment; compare a securely stored verifier/hash, rate-limit attempts, lock or delay repeated failures, and audit success/failure without storing the submitted code.
5. Recovery must atomically rotate the owner identity/credential mapping, revoke existing sessions where supported, and issue a Firebase-authenticated session only after the change succeeds.
6. Do not create a public client-side recovery check, place the code in RTDB readable by clients, or hardcode it in JavaScript.
7. Keep a recovery lockout and secure offline recovery procedure. Do not allow a recovery attempt to alter Driver or Customer accounts.

## 5. Firebase-only / free-tier deployment gate

The Firebase security foundation requires a trusted credential verifier and Firebase Custom Token issuer. Firebase documentation states that custom tokens are minted by a trusted server and then exchanged by the client using `signInWithCustomToken()`. Firebase also documents that Cloud Functions deployment requires the Blaze plan; Spark does not include paid Google Cloud products such as Cloud Run. Therefore:
- Do not deploy Cloud Functions/Cloud Run, enable billing, add Cloudflare/Supabase, or introduce a second backend.
- Do not replace the secure issuer with frontend password comparison or a public RTDB password lookup.
- Keep the implementation at a safe non-production gate until a trusted Firebase-only runtime that satisfies the no-paid-services constraint is confirmed.
- Emulator/local tests and source-side preparation may continue without touching production data.

## 6. Required implementation order

1. Read-only export and review of current Firebase Auth users/settings, RTDB rules, Storage rules, and sanitized schema/UID mappings.
2. Establish a trusted, Spark-compatible token/recovery execution path or document the blocker without weakening security.
3. Write and test role/ownership rules in an emulator or isolated staging environment, including negative cross-user tests.
4. Implement the trusted issuer and recovery transaction; then migrate each panel to Firebase Auth sessions.
5. Preserve existing UIDs and accounts; do not bulk-reset passwords or delete legacy records.
6. Verify role-specific UX, session expiry/logout, recovery lockout, data isolation, and business regression tests.
7. Production release only after review, backup, rollback plan, and explicit authorization.

## 7. Explicitly not done

- No production Firebase Console state, deployed rules, or live Auth users were inspected or changed.
- No password, Recovery Code, service-account key, or other secret was read or copied.
- No production records or accounts were changed.
- No login UI, authentication handler, or deployed backend was changed.
- No claim is made that authentication or recovery is fixed.
