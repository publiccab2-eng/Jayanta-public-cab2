# Public Cab API v2 — protected business API permission map

Date: 2026-12-28
Branch: security-connection-audit-2026-12-28
Status: design gate derived from the active UI audit; not a deployed API.

## Security baseline

Every protected route must authenticate a Firebase ID token through the v2 session authenticator and re-check the fresh D1 account mapping. The route must derive `uid`, `accountId`, and the selected `role` only from that verified principal. Request-body fields such as `role`, `accountId`, `ownerAccountId`, `driverId`, `customerPhone`, or a localStorage key are never authority.

Default deny. Each operation needs an explicit role allow-list, a server-loaded resource, an ownership/relationship check, field allow-list, and (for writes) a valid state transition. Return customer-safe DTOs separately from private driver/company DTOs. Never expose password hashes, Firebase tokens, internal settlement values, private documents, payment-proof URLs, or admin secrets.

## Role and resource map

| Role | Candidate API resource/actions | Required authorization boundary | Current evidence / unresolved prerequisite |
|---|---|---|---|
| customer | Create booking; read own booking/status/history; cancel own booking while Pending; create/read own support ticket | Customer principal; booking/customer ownership resolved server-side from authenticated account mapping; cancellation only when current state is Pending; customer response DTO excludes hidden company per-km charge and driver earnings | Active `index.html` creates `bookings/{bookingId}`, checks `customers/{phone}`, cancels Pending bookings and creates support tickets. A stable fresh customer-to-phone/booking identity schema is not yet defined. |
| driver | Read own profile; update own online state/location; list eligible pending bookings; accept/update assigned trip; read own trip history and private earnings | Driver principal; driver record linked server-side to account; booking eligibility requires Online + exact vehicle category; trip writes require assignment/transition checks; earnings breakdown only for owning driver | Active `index.html` uses driver record, category, online flag, liveLocation and bookings. Fresh driver profile and booking schemas, matching/claim atomicity, and state machine are not yet defined. |
| service_provider | Read/update own permitted profile; view own subscription/payment state; submit own subscription/payment requests | Service-provider principal; exact account-to-provider record mapping; payment proof and subscription records scoped to that provider; company review actions excluded | Active UI audit confirms client-side service-provider login and direct RTDB use, but the inspected excerpts do not establish complete action/schema inventory. |
| manager | No endpoint enabled by this map yet | Must define assigned area/records and delegated capabilities; never inherit admin access by role name | Manager appears in role allow-list and partner/field-worker UI family; exact permission scope requires full action inventory. |
| employee / applicant | No business endpoint enabled by this map yet | Separate lifecycle and account linking; applicant sees own application and assigned documents only; employee sees own records/documents only | Active HTML audit says the complete workflow is not established in the two active entry points. |
| society_owner | No business endpoint enabled by this map yet | Own property only; subscription/payment operations tied to owned property; company approval is separate | Standalone app relationship model and property schema need inspection before routes. |
| security_guard | No business endpoint enabled by this map yet | Assigned property/gate/shift only; no owner or flat-member privileges | Standalone app relationship model needs inspection. |
| flat_member | No business endpoint enabled by this map yet | Own flat and linked property only; no other flat/member records | Standalone app relationship model needs inspection. |
| admin | No general-purpose admin endpoint enabled by this map yet | Separate server-provisioned admin identity; explicit action-by-action permissions and audit logging; no frontend constants or client role selection | `admin-index.html` contains legacy admin UI; admin credential replacement and provisioning must be designed before enabling. |

## Data exposure rules to carry into DTO design

- Customer booking/history/receipt responses: completed total fare, separately visible Platform Fee, assigned driver's name and phone only. Exclude hidden per-km company charge, driver earnings, deductions, commission and savings.
- Driver history: simple fare entry by default; itemized deduction/earnings details only after verifying the requesting driver owns that trip.
- Company/admin financial and payment-review data: separate admin-only DTOs and routes; no customer/driver cross-panel leakage.
- Applicant/employee documents: private object access after exact account assignment check; never public URLs.
- Society records: enforce property/flat/guard relationships server-side, not merely selected IDs in the client.

## Endpoint implementation order

1. Define fresh identity-link tables and provisioning rules for customer, driver and service_provider. Do not import legacy account data.
2. Define the minimum resource schemas and repository methods needed to resolve ownership without trusting request identifiers.
3. Implement a read-only authenticated `/v2/me` profile/role endpoint only after a safe profile projection and account-link schema are available.
4. Implement Customer booking create/read/cancel with ownership and state-transition tests.
5. Implement Driver online/location/eligible-booking/claim/trip routes with category matching, atomic assignment and private earnings tests.
6. Implement Service Provider subscription/payment routes after its workflow inventory and proof-file access rules are mapped.
7. Design separate explicit policies for Admin, employee/applicant and Society Gate roles; do not grant broad access as a shortcut.

## Test gates

For each route: missing/invalid token; inactive account; role mismatch; forged account/owner IDs; cross-account access; cross-role access; malformed/oversized payload; disallowed fields; invalid state transition; response field-leak assertions; repository failure; idempotency for retryable writes. Tests must use synthetic fixtures only.

## Non-goals

This map does not implement endpoints, change Firebase rules, modify the live Worker, migrate frontend login, import production data, or perform production cutover. The separate unused `driver-panel.html` and `driver-index.html` files remain excluded.
