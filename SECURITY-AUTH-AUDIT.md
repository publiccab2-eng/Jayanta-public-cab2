# Public Cab Authentication Security Audit

Audit date: 2026-12-28
Branch reviewed: `feature/recruitment-backend-v1`
Firebase project referenced by the client pages: `public-service-11054`

## Scope
Read-only source inspection of `index.html`, `admin-index.html`, and `driver-panel.html`. No production data, account records, credentials, Firebase rules, or deployed services were changed.

## Confirmed findings

1. **Client-side owner credential check exists.** The three pages define owner phone/password constants in browser JavaScript and `verifyAdminLogin()` compares the entered values directly in the browser. These values are exposed to every visitor who can download the HTML and must be treated as compromised. Do not reproduce or reuse them.
2. **Driver login verifies passwords in the browser.** `loginDriver()` searches the in-memory `allDrivers` collection and compares each record's `password` field with the entered password.
3. **Service-provider login verifies passwords in the browser.** `loginServiceProvider()` searches `allServices` and compares the record's `password` field in the browser.
4. **Partner/staff login verifies passwords in the browser.** `loginPartner()` searches `allPartners` and compares the record's `password` field in the browser. A later partner-panel script also repeats this pattern.
5. **Broad private collection listeners are installed by the public page.** The source subscribes to whole-node `customers`, `drivers`, `partners`, `serviceProviders`, `bookings`, and payment-related data. This conflicts with the required public/customer/driver/company role isolation unless the deployed database rules already deny these reads. The rules were not present in this repository tree, so effective production access cannot be confirmed.
6. **Firebase Authentication is not initialized by these pages.** The visible SDK includes Firebase App, Realtime Database, and Storage compatibility scripts, but no Firebase Auth SDK or `signInWithCustomToken` flow was found in the inspected page source.
7. **The shared login gateway is not proof of authentication.** It checks browser localStorage values such as `pc_auth_token` and `pc_customer_logged_in`; a localStorage marker is not a verified Firebase identity token.

## Safety decision

Do not patch only the login buttons or add a client-side hash check. That would leave account data exposed and would not create a trusted identity. Do not delete or bulk-migrate existing user records.

## Required secure implementation sequence

1. Obtain the deployed Realtime Database and Storage rules and map the existing account paths/fields without exposing account data.
2. Establish a trusted server-side phone/password verifier that issues Firebase custom tokens for project `public-service-11054`, with authoritative role claims and rate limiting. The signing credential must remain server-side.
3. Confirm the permitted hosting/runtime for that issuer. Firebase custom-token signing requires trusted server-side credentials; a browser-only Firebase page cannot safely mint tokens. Keep the free-tier requirement and Firebase-backend constraint; do not silently deploy a separate Worker or enable a paid plan.
4. Add Firebase Auth to each client page and replace every client-side password comparison, owner constant, localStorage-only login, and broad public-page account listener.
5. Enforce role/ownership checks in Realtime Database and Storage rules and in privileged server endpoints before releasing the change.
6. Test customer, driver, service provider, staff/manager, and company access; negative cross-role reads/writes; logout/token expiry; legacy-account transition; registration; and Android WebView login.
7. Deploy only after rules and issuer are configured and verified. Never expose service-account JSON/private keys in source control.

## Blocking configuration

The repository does not contain the deployed Firebase security rules or a trusted Firebase custom-token issuer configuration. The current connected tools do not expose a safe way to create or retrieve a Firebase service-account private key. These are required to complete secure phone/password custom-token authentication. No secrets should be pasted into source files or committed to Git.
