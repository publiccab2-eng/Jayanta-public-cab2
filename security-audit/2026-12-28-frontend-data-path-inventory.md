# Public Cab frontend data-path inventory
Date: 2026-12-28
Branch: security-connection-audit-2026-12-28

This is a static source inventory of literal/template Firebase Realtime Database `.ref(...)` expressions. It is not a complete runtime authorization map: computed paths, indirect wrappers, dynamic values and listeners may require separate tracing.

| File | `.ref(...)` expression matches | Distinct literal/template paths |
|---|---:|---:|
| `index.html` | 169 | 60 |
| `admin-index.html` | 165 | 61 |
| `driver-panel.html` | 175 | 57 |

## Shared path families observed
- `settings/*`, `vehicleRates`, `settings/vehicleControls`, `settings/serviceCategoryControls`
- `customers/*`, `drivers/*`, `serviceProviders/*`, `partners/*`
- `bookings/*`, `payments/*`, `serviceOrders/*`
- `supportTickets/*`, `accountDeletionRequests/*`, `blockedDevices/*`
- `driverUniqueIndexes`, `driverRegistrationSecurityEvents`
- `referralRewards/*`, `referralBookingCompletions/*`, `driverCommissionLedger/*`
- `driverEmergencyWithdrawals/*`, `driverAccidentClaims/*`
- `areaProfitLedger`, `staffWithdrawals`, `visitors`, `appSuggestions`
- `publicCabFund/*`, `broadcastNotifications`, `driverFaceChecks/*`

## Migration implications
1. These direct client database calls must be replaced or disabled behind a server-authorized API before production security can be claimed.
2. A path name alone does not establish safe permissions. Each read/write must be mapped to role, record owner, panel/section, permitted fields, and business transition.
3. Shared frontend source does not mean shared access: Customer, Driver, Service Provider, Employee, Applicant, Society roles and Admin must receive separately scoped data.
4. No database rules were changed. This inventory must be reconciled against the actual deployed RTDB rules and runtime calls before implementing the migration.

## Static-source limitations
- Template placeholders such as `{id}` represent interpolated identifiers, not literal database keys.
- Some database access may be hidden behind helper functions or dynamically assembled path strings.
- The counts are expression counts, not unique runtime requests.
