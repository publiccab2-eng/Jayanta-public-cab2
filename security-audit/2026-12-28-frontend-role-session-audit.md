# Public Cab frontend role/session audit — 2026-12-28

## Scope and safety
Read-only audit of the active frontend entry points `index.html` and `admin-index.html` against the isolated API v2 authentication routes on branch `security-connection-audit-2026-12-28`.

The separate `driver-panel.html` and `driver-index.html` files are unused placeholders. They are explicitly excluded from implementation, migration and security work. No production account, database, Worker, DNS, Firebase rules or frontend runtime code was changed by this audit.

## Findings by active role / entry point

| Role or panel | Current source behavior | Security/session finding |
|---|---|---|
| Customer | Shared customer/profile/job login state is partly represented by localStorage keys and a client-created user object. The page reads and writes customer records directly through Firebase RTDB. | Local browser state is not an authenticated identity. No verified API v2 session is used to authorize customer data operations. |
| Driver | `index.html` loads driver records into `allDrivers`; `loginDriver()` compares the submitted password against `d.password` in browser JavaScript, then stores `pc_driver_id` in localStorage. Logout clears that local ID. | Password verification and account selection are client-side. A stored driver ID is not proof of identity; direct RTDB reads/writes remain outside the v2 authorization boundary. |
| Service Provider | `loginServiceProvider()` searches the browser-loaded `allServices` collection and compares `s.password` in the browser. Registration writes the submitted password into the RTDB record. | Plaintext credential handling and client-side authentication; no server-issued session or protected service-provider API. |
| Partner / field worker / manager | `loginPartner()` searches browser-loaded `allPartners`, compares the submitted password in JavaScript, and stores the selected ID and role in localStorage. Registration writes the password to RTDB. | Role selection is browser-controlled and localStorage-backed; it is not server authorization. |
| Company Admin | `admin-index.html` contains administrator credential constants in frontend JavaScript and `verifyAdminLogin()` compares user input against them in the browser. | Static frontend credentials are exposed to page source and cannot authenticate or authorize admin API requests. Replace only after secure server provisioning and admin-authorized role mapping are ready. |
| Employee / Applicant | The active HTML pair does not establish a complete v2 session path for these roles. The separate job-application page and its current authentication/storage workflow require their own scoped migration design. | Do not infer an authenticated employee/applicant session from form submission or browser state. Keep them blocked from v2 login until their role-specific lifecycle and private document APIs are ready. |
| Society Owner / Security Guard / Flat Member | These roles use separate standalone app flows, not the active `index.html` / `admin-index.html` login surfaces audited here. | Must be integrated as distinct roles with property/flat/guard relationship checks; no cross-role session assumption is valid. |

## Shared implementation observations
- The active pages load Firebase App, Realtime Database and Storage compat SDKs, but the inspected script imports do not load Firebase Auth compat or call `signInWithCustomToken`.
- Multiple account identifiers, role hints and UI restoration values are stored in localStorage. These may be used for non-sensitive UI restoration only; they cannot authorize protected data access.
- The pages perform many direct RTDB reads and writes. A login-only change would leave those business operations outside the API v2 authorization boundary.
- Existing role workflows and UI section placement are coupled to the legacy RTDB data model. Replacing only login handlers would risk both account lockout and continued unauthorized data access.

## API v2 integration readiness
The isolated Worker source currently exposes:
- `POST /v2/auth/login` — phone/password/allow-listed role; returns Firebase ID and refresh tokens after server-side credential verification.
- `POST /v2/auth/refresh` — refresh-token exchange and current account/session revalidation.
- `GET /v2/auth/session` — verifies the Firebase ID token and rechecks the D1 account mapping.

However, frontend integration is **not ready**:
1. The isolated D1 auth database has not been provisioned/applied and has no reviewed account mappings.
2. The v2 Worker has no verified `AUTH_DB` binding and required Firebase Web API key configuration is not present.
3. The v2 Worker is not attached to a production API hostname; the frontend cannot safely assume a stable API origin.
4. The v2 Worker currently has authentication/session routes only, not the protected business-data endpoints needed to replace the pages' direct RTDB access.
5. A browser refresh-token storage strategy and cross-origin cookie/session topology have not been implemented or tested.
6. Logout/revocation, account provisioning, password-reset and account lifecycle workflows need end-to-end tests before any role is switched.

## Safe integration decision
**No frontend login/session handler was replaced in this audit.** Do not connect the live pages to v2 yet, and do not remove legacy login handlers in isolation. Keep the current production system untouched while the following prerequisites are implemented in the isolated environment:

1. Define a fresh, reviewed account-provisioning workflow and exact role-to-Firebase-UID mapping. Do not copy legacy plaintext passwords or import operational account data by default.
2. Provision and test the isolated D1 auth schema and Worker bindings without using the legacy production database.
3. Implement protected business APIs for each role and map the existing read/write operations to server-enforced role, ownership, field and state-transition policies.
4. Establish a secure browser session design. Prefer an HttpOnly, Secure, SameSite cookie if the final API origin and CORS topology support it; do not place refresh tokens or credentials in localStorage.
5. Complete synthetic end-to-end tests for each role: valid/invalid login, wrong-panel denial, reload, token expiry/refresh, logout, disabled account, cross-account access and cross-role denial.
6. Migrate one role at a time in a staging copy, preserving the existing UI sections and role workflows. Only after the corresponding business APIs and tests pass should that role's client-side password comparison be removed.
7. Keep production cutover, old Worker replacement, Firebase rules changes and account/data deletion out of scope until separately validated and explicitly authorized.

## Evidence locations
- `index.html`: driver login/logout, service-provider login/logout, partner login, shared login/session helper and localStorage session hints.
- `admin-index.html`: company admin login, plus duplicated driver/service-provider/partner login functions in the company-panel source.
- `worker-v2/src/index.js`: current v2 login, refresh and session routes.
- `worker-v2/src/auth/login-service.js`, `session-auth.js`, `refresh-service.js`, and `d1-account-repository.js`: server-side credential/session implementation.

## Result
This is a source audit and integration-readiness gate, not a production security fix. The next implementation unit must satisfy the provisioning and protected-business-API prerequisites above; no login migration should be represented as complete until role-specific end-to-end tests pass.
