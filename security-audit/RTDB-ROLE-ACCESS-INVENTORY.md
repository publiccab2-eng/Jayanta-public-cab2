# Public Cab RTDB access-surface inventory and role isolation plan

Status: static source inspection only. This document describes paths and access patterns found in HTML source; it is NOT a live Firebase data export, deployed-rules review, or proof that all paths exist in production.

Repository: `publiccab2-eng/Jayanta-public-cab2`
Source ref: `main` as inspected 2026-12-29
Security branch: `firebase-only-security-foundation`
Recorded Firebase project: `public-service-11054`

## 1. Critical discovery: panel files contain shared privileged code

The source files `admin-index.html`, `driver-panel.html`, and `index.html` all contain many of the same broad data listeners and management functions. In particular, the Driver and Customer HTML sources contain code that reads whole collections such as `customers`, `drivers`, `bookings`, `supportTickets`, `serviceProviders`, `partners`, and `payments`, plus staff/financial ledgers. Some of this appears to be shared or hidden panel code. Hiding a panel or tab does not prevent JavaScript execution or protect Firebase data.

This is a high-priority role-isolation defect. Do not assume that a standalone Driver or Customer page is safe because Company UI is visually hidden. Every Firebase read/write must be rejected by server-enforced Firebase Rules unless the authenticated UID, role, ownership, and operation are explicitly allowed.

## 2. Observed top-level RTDB path families

The following path names are present as literal or dynamic references in the source. This inventory is indicative, not exhaustive; dynamic template paths and nested fields also occur.

### Identity and profiles
- `customers/{phone-or-id}`, `customers`
- `drivers/{driverId}`, `drivers`
- `serviceProviders/{providerId}`, `serviceProviders`
- `partners/{partnerId}`, `partners`
- `blockedDevices`
- `driverUniqueIndexes`
- `driverRegistrationSecurityEvents`

### Trips, operations, and communications
- `bookings/{bookingId}`, `bookings`
- `supportTickets/{ticketId}`, `supportTickets`
- `serviceOrders/{orderId}`, `serviceOrders`
- `accountDeletionRequests/{requestId}`
- `appSuggestions/{suggestionId}`
- `driverFaceChecks/{driverId-or-checkId}`

### Payments, wallets, and finance
- `payments/{paymentId}`, `payments`
- `paymentUtrIndex/{key}`
- `driverCommissionLedger/{driverId}/{bookingId}`
- `driverEmergencyWithdrawals/{id}`
- `driverAccidentClaims/{id}`
- `referralRewards/{id}`
- `referralBookingCompletions/{role}/{userId}/{bookingId}`
- `areaProfitLedger`
- `staffWithdrawals`
- `publicCabFund/companyPool`
- `publicCabFund/settlementLedger`

### Configuration and public content
- `settings` and nested settings, including `settings/publicCabFundSettings`, `settings/vehicleControls`, `settings/serviceCategoryControls`, `settings/companyDocuments`
- `publicConfig/appSettings` and nested public app settings
- `vehicleRates`
- `visitors`

## 3. Broad collection listeners found in source

The Company source contains whole-node listeners for `settings`, `customers`, `drivers`, `bookings`, `supportTickets`, `serviceProviders`, `partners`, `payments`, `visitors`, `areaProfitLedger`, and `staffWithdrawals`.

The Driver source also contains whole-node listeners for `settings`, `customers`, `drivers`, `bookings`, `supportTickets`, `serviceProviders`, `partners`, `payments`, `visitors`, `areaProfitLedger`, and `staffWithdrawals`. Additional shared financial and emergency modules read ledgers and fund settings.

The Customer source contains whole-node listeners for `customers`, `drivers`, `bookings`, `supportTickets`, `serviceProviders`, `partners`, `payments`, `visitors`, `areaProfitLedger`, and `staffWithdrawals`, plus shared SOS and fund modules.

**Implication:** A role-specific rewrite must first remove or isolate privileged listeners from the wrong panel source. Rules should deny unauthorized collection reads even before those frontends are cleaned up. Do not temporarily grant broad read access just to keep existing screens working.

## 4. Target authorization matrix (design contract; not deployed rules)

| Data family | Customer | Driver | Service Provider / Worker | Company |
|---|---|---|---|---|
| Customer profile | Own record only | No direct profile access; only minimal booking contact fields for assigned trip | No access unless explicitly assigned workflow requires a limited field | Authorized company operations only |
| Driver profile / KYC | No access | Own profile; own KYC only | No access | Authorized review and operations |
| Provider / Partner profile | No access | No access | Own profile and assigned work only | Authorized company operations |
| Bookings | Own bookings only | Assigned bookings only; own trip/earnings fields | Only explicitly assigned service orders | Company operational access |
| Payments | Own payment requests and safe status only | Own payment requests and safe status only | Own subscription/payment status only | Authorized finance staff |
| Driver earnings / commission / savings ledgers | No access | Own records only | No access | Authorized finance staff |
| Support tickets | Own tickets only | Own tickets only | Own tickets only | Authorized support staff |
| Company settings / secrets | Public-safe config only | Public-safe config plus only necessary driver controls | Public-safe config plus only necessary service controls | Authorized company staff; secrets server-only |
| Public app config | Read public-safe fields only | Read public-safe fields only | Read public-safe fields only | Authorized write |
| Company fund / profit / staff withdrawals | No access | Only own emergency savings/withdrawal/claim status, if applicable | No access | Authorized finance staff |

The matrix is intentionally conservative. Before implementation, map every actual UI operation to a specific allowed field/path and role. Never give a role access to an entire parent node if it contains other roles' private records.

## 5. Immediate deny-by-default rule requirements

- Require a valid Firebase Authentication identity for every private path.
- Do not authorize from `localStorage`, URL parameters, record IDs, client-provided role strings, or hidden DOM sections.
- Role claims must be assigned by a trusted issuer/admin process and cannot be self-written by clients.
- Customer reads/writes must be limited to the authenticated customer's own UID-mapped record. Driver and provider records likewise.
- A driver may read a booking only if the backend-controlled assignment matches their UID; only explicitly approved fields may be updated during that trip.
- Customers must never read driver KYC, internal earnings, commission, wallet dues, savings ledgers, other customers, or company finance records.
- Drivers must never read customer collections, other drivers, Company management data, staff withdrawals, or unrelated payments.
- Service Providers/Workers must be scoped to their own profile, subscription, and assigned service orders.
- Company permissions should be split by capability where practical (support, finance, KYC, configuration); do not equate every staff account with full owner access.
- Use validation for allowed fields and state transitions. Protect immutable IDs, owner IDs, role fields, approval fields, and server-calculated money.
- Storage objects require matching role/owner checks and private download paths; database rules alone do not protect Storage.
- No rules change until actual production rules and data schema are exported and backed up.

## 6. Safe migration order

1. Export current RTDB rules, Storage rules, Auth user metadata, and a sanitized schema/path inventory from the existing project. Do not export plaintext secrets or passwords into GitHub.
2. Build an identity mapping from each existing phone-based account to a stable Firebase Auth UID without changing or deleting legacy profile records.
3. Classify each dynamic path and every read/write site in the three HTML files.
4. Remove Company/Driver/Provider management modules and listeners from Customer and Driver delivery artifacts where they do not belong; preserve relevant business features in the correct panel.
5. Design RTDB and Storage rules against the matrix; test in emulator/staging with positive and negative role/ownership tests.
6. Only after a secure trusted issuer and recovery runtime is available, migrate clients to Firebase Auth sessions.
7. Run regression tests for bookings, fare visibility, driver online/offline, KYC, wallet, subscriptions, payments, support, emergency workflows, and service orders.
8. Back up, stage, review, and obtain explicit approval before production rules or data changes.

## 7. Blockers and limits

- The current GitHub source does not include a confirmed deployed RTDB rules export, Storage rules export, Firebase Auth UID map, or trusted token issuer.
- The current connected session does not expose Firebase Console project state. Production rules, active users, and live schema cannot be confirmed here.
- A static HTML source audit cannot prove actual production data shape or deployed permissions.
- Do not create permissive rules, invent UID mappings, or add a browser-side "admin secret" as a workaround.
- Do not add Cloudflare, Supabase, another Firebase project, paid runtime, or billing upgrade; preserve Firebase-only and free-tier requirements.

## 8. Explicitly not done

No Firebase project, Authentication user, RTDB record, Storage object, rule, or production setting was read or changed. No production data was copied. This is a source-derived planning and risk document only.
