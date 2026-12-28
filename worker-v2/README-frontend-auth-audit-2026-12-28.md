# Public Cab frontend authentication audit — 2026-12-28

## Scope inspected
- `index.html` (customer and shared role entry points)
- `admin-index.html` (company control panel)
- `driver-panel.html` (driver app/panel)
- API v2 Worker authentication routes and D1 account repository

## Findings from the current branch source

### Critical: existing panel authentication is not connected to API v2
- Customer/shared login currently relies on browser-side application state and legacy Firebase Realtime Database records.
- Driver login searches the client-loaded `allDrivers` collection and compares a supplied password in browser code.
- Service-provider and partner login paths similarly compare passwords against client-side loaded records.
- Admin panel login compares against constants embedded in the HTML source. The same pattern is present in the driver-panel HTML copy.
- Browser localStorage values such as role/account IDs and a token-like field are used as UI state; they are not proof of server authorization.
- The current pages initialize Firebase Realtime Database and Storage directly. No API v2 login or refresh integration was found in the inspected source.

### Required before frontend cutover
1. Provision a reviewed, isolated D1 account mapping and secure password-hash records for each role. The current isolated auth database was previously verified empty; no legacy account import is authorized.
2. Define the account provisioning and password-reset workflow before any user can authenticate against v2.
3. Replace browser-side password comparisons and embedded admin credential checks with the API v2 phone/password login flow. Never send or store plaintext passwords beyond the login request and never keep passwords in local/session storage.
4. Persist the rotated Firebase refresh token only in an appropriately protected client session mechanism; refresh through `/v2/auth/refresh`, then use the returned ID token for protected API requests. The current v2 routes do not yet provide the complete business-data API.
5. Enforce authorization on every business-data endpoint before removing the legacy Firebase data access. Hiding panel sections or checking localStorage is not authorization.
6. Implement logout and account-wide revocation. Clearing browser storage is local logout only; it does not revoke a copied Firebase refresh token.
7. Migrate each role independently and run end-to-end tests for customer, driver, service provider, employee/manager/admin, applicant and Society Gate roles, including cross-role denial.

## Safety decision
No frontend authentication code was changed in this batch. Replacing only the login screen while the pages continue reading/writing legacy Firebase paths would create a misleading security boundary and could break production workflows. Do not deploy API v2 login to the live pages until account provisioning, protected business APIs, and role-by-role integration tests are ready.

## Latest backend status
The v2 refresh route is rate-limited using SHA-256 digests of refresh token and client IP, and the refreshed ID token is revalidated against the current D1 account mapping. Automated tests passed for the latest route and documentation commits. These tests do not prove live Firebase integration or production readiness.
