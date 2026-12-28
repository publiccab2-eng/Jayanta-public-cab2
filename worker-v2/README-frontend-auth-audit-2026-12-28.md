# Public Cab frontend authentication audit — 2026-12-28

Branch: `security-connection-audit-2026-12-28`

## Scope and active-file boundary

- `index.html`: active Customer, Driver, Service Provider, Partner/Manager/Field Worker and shared job/application entry points.
- `admin-index.html`: active Company/Admin panel.
- `Public-Cab.Job.html`: separate Applicant application/tracking flow.
- `PublicCab_SocietyGate.html`: Society Gate entry shell; the standalone Owner, Security Guard and Flat Member applications must be audited separately before migration.
- `worker-v2/src/index.js` and `worker-v2/src/auth/*`: isolated API v2 authentication implementation.

The separate `driver-panel.html` and `driver-index.html` are not active implementation targets. They are excluded from migration and code changes. The active Driver flow is in `index.html`. Service Provider remains inside `index.html` and is not to be removed or redesigned.

## Role-by-role findings from the current source

### Customer — `index.html`

- Shared login handler: `pcSubmitJobLogin`.
- It reads `customers/{phone}` directly through Firebase Realtime Database.
- It creates a customer record from the browser when none exists, and may add a plaintext password to an existing legacy customer record that has no password.
- It compares the supplied password in browser JavaScript.
- It stores user/profile/role and a logged-in marker in localStorage (`pc_auth_user`, `pc_cust_name`, `pc_cust_phone`, `pc_auth_role`, `pc_customer_logged_in`). These are UI state only, not server-verifiable authentication.
- `pcIsLoggedIn` accepts those local values as logged-in state; it does not verify an API v2 session.

**Result:** not connected to API v2; current customer login and account creation are client-side and rely on legacy RTDB.

### Driver — `index.html`

- `loginDriver` searches browser-loaded `allDrivers` and compares `d.phone` and `d.password) in the browser.
- It stores only `pc_driver_id` in localStorage; `logoutDriver` removes that value.
- Driver status checks are also based on the client-loaded record.
- The Driver panel/dashboard is in `index.html`; do not modify the unused standalone driver placeholder files.

**Result:** not connected to API v2; localStorage driver ID is not proof of identity or authorization.

### Service Provider — `index.html`

- `loginServiceProvider` searches browser-loaded `allServices` and compares phone/password client-side.
- It stores `pc_service_id` in localStorage; logout clears that local value.
- Registration writes phone and password fields directly to the legacy RTDB record.

**Result:** not connected to API v2. Preserve the existing Service Provider portal and workflows; migrate only after its complete route/data contract is ready.

### Partner / Manager / Field Worker — `index.html`

- `loginPartner` searches browser-loaded `allPartners` and compares phone/password client-side.
- It trusts the record's `role` to choose the panel and stores `pc_partner_id` and `pc_partner_role` in localStorage.
- Logout clears local state only.

**Result:** not connected to API v2. Role and account assignment must be resolved by the server, not accepted from browser state.

### Admin / Company — `admin-index.html`

- `verifyAdminLogin` compares phone/password with `ADMIN_PHONE` and `ADMIN_PASS` constants embedded in the HTML.
- Successful login only toggles CSS/body state and opens the Admin panel; no server-issued session is created.
- `exitAdminPanel` removes the local CSS state and reopens the login modal.

**Result:** client-side credential check only. Admin must use an explicitly provisioned server-side account and permission checks; no frontend constants or self-assigned Admin role.

### Applicant — `Public-Cab.Job.html`

- Creates/signs in to Firebase Email/Password Auth using a synthetic address of the form `applicant_<phone>@apply.publiccab.invalid`.
- Reads/writes application records directly in RTDB and stores the uploaded PDF as base64 in the application record.
- Applicant login uses the synthetic email/password path, not the required phone/password custom-token flow.

**Result:** incompatible with the phone/password-only custom-token requirement and private-document API boundary. Must be migrated as its own role, preserving application tracking and private letter access.

### Society Gate roles

- `PublicCab_SocietyGate.html` is an entry shell; the actual Owner, Security Guard and Flat Member standalone applications and their role-linking/auth flows are not present in this file's entry markup.
- Do not treat the shell as proof that those three role flows are implemented or authenticated.

**Result:** requires a separate source audit of the three standalone apps before migration. No Society Gate login changes are made in this step.

## API v2 state verified on this branch

Implemented routes in `worker-v2/src/index.js`:

- `GET /v2/health`
- `POST /v2/auth/login`
- `POST /v2/auth/refresh`
- `GET /v2/auth/session`

The login service resolves an account through the injected D1 repository, checks normalized phone, allowed role, password hash, account status and Firebase UID mapping, then returns Firebase ID/refresh tokens. Refresh rotates Firebase tokens and revalidates the new ID token against current account state. Session authentication checks signed Firebase token claims against the current account record and auth version.

**Important boundary:** API v2 does not yet provide the complete protected business-data API for bookings, driver operations, Service Provider, Partner/Manager/Worker, Admin, Applicant, documents, wallets, payments, notifications or Society Gate. The isolated D1 account database is documented as empty. No account provisioning, user import or Firebase account creation is authorized by this audit. The Worker is not a production replacement and no frontend currently calls these v2 routes.

## Safe integration decision

Do not replace any live login handler or point a production panel at API v2 yet. Doing only the login exchange while the page continues to read/write legacy RTDB would leave the data path unauthenticated and could break existing operations.

Before any panel cutover, complete these gates:

1. Define and test an operator-authorized provisioning process for each supported role. Do not import legacy users or create accounts without explicit authorization and verified fresh inputs.
2. Complete protected business-data endpoints for the exact operations used by each panel, with server-derived identity, role, resource ownership, field-level authorization and audit logging.
3. Establish the client session adapter for custom-token exchange, ID-token use, refresh-token rotation, expiry handling, logout and account-wide revocation. Never store plaintext passwords or treat localStorage role/ID values as authorization.
4. Keep the existing phone-number + password user experience. Do not introduce phone OTP, email sign-in or email verification.
5. Migrate one role at a time in an isolated branch/build and run positive, negative, cross-role and regression tests before any production cutover.
6. Keep current production Worker, Firebase project/data/rules, account records and all existing panels unchanged until tests pass and the user explicitly authorizes cutover.

## Verification status

- The GitHub Actions run for commit `9f35cb31680f02280c560a9d4494c90d44279a16` completed successfully: `auth-tests` passed.
- This verifies the isolated API v2 authentication unit-test workflow only. It does not verify live Firebase integration, a populated account store, frontend login, protected business APIs or production readiness.
- No frontend source, production deployment, production account, database, Firebase rules, Worker binding, secret or DNS setting was changed by this audit.
