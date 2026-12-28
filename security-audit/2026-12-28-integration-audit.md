# Public Cab fresh rebuild — security integration audit
Date: 2026-12-28
Branch: security-connection-audit-2026-12-28

## Scope
Read-only audit of the current repository sources and deployed Worker topology. No production resources, data, secrets, DNS, or live rules were changed.

## Verified frontend findings
- `index.html` initializes Firebase Realtime Database and contains direct client-side writes to customer, booking, driver, payment, partner, settings and other paths. A representative sample includes `customers/{phone}`, `bookings/{bookingId}`, `drivers/{driverId}`, `payments/{paymentId}`, `partners/{id}`, and `settings/*`.
- `admin-index.html` initializes Firebase Realtime Database; source scan counted 193 direct `db.ref(...)` calls. Its `verifyAdminLogin()` compares the entered values with `ADMIN_PHONE` and `ADMIN_PASS` in browser JavaScript. This is not a server-authenticated admin session.
- `driver-panel.html` initializes Firebase Realtime Database; source scan counted 189 direct `db.ref(...)` calls. Its `loginDriver()` searches the browser-loaded `allDrivers` collection and compares `d.phone` and `d.password` client-side. It also updates driver online/offline state directly from the browser.
- `Public-Cab.Job.html` uses Firebase Email/Password Auth with a synthetic `applicant_<phone>@apply.publiccab.invalid` address, and stores the uploaded PDF as base64 inside the Realtime Database application record. This conflicts with the phone+password-only custom-token authentication requirement and private document-storage requirement.
- `PublicCab_SocietyGate.html` is a compact integration shell; its content must be checked against the intended three standalone apps before any migration is designed.

## Verified Worker topology
- `public-cab-api-v2` is deployed but has no enabled public endpoint/domain. Its current source is only a health/credential check and returns 503 for all other API paths.
- `public-cab-api` remains the production Worker attached to `api.publiccab.online`. It must not be replaced until the new implementation passes integration and security tests and the user authorizes cutover.
- A new Supabase project was not returned by the connected Supabase project/organization listing. No new Supabase configuration is assumed.

## Blocking requirements before production migration
1. Obtain and verify Firebase RTDB and Storage rules; repository does not contain authoritative rules files.
2. Define the server-issued custom-token login contract for every role, including applicant and society roles; remove client-side password comparisons and synthetic email/password login.
3. Map every direct RTDB read/write to a backend endpoint with role, ownership, section and field-level authorization.
4. Move private PDFs, applicant documents, payment proofs and other private media out of RTDB base64 records into private object storage with short-lived authorized access.
5. Define and test migration/rollback without deleting or modifying existing production accounts/data.
6. Implement push subscription and delivery only after browser permission, VAPID configuration and per-device ownership checks are verified.

## Safety decision
Do not route `api.publiccab.online` to the v2 Worker yet. The v2 Worker is not a complete API. Do not claim that database or storage is secure until live rules and all access paths are inspected and tested.
