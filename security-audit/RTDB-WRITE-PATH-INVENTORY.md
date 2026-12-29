# RTDB Write-Path Inventory — Source Audit

**Scope:** static inspection of the three panel HTML files on `firebase-only-security-foundation`. This records client-side Realtime Database mutation call sites visible in source; it is not a live database schema, deployed-rules audit, or proof that any write currently succeeds.

## Files inspected

| File | Source lines | Blob SHA |
|---|---:|---|
| `index.html` | 10,884 | `b71b76d4fb08d345afcd1f59ea1e1cc9f3094cbd` |
| `admin-index.html` | 10,555 | `4df4df30fda6c9dfbfce7a7cabfd85d5a7309669` |
| `driver-panel.html` | 13,607 | `184c23ef03dc8ee2f6ec5f73965f1d4a6ef14fa3` |

## Important interpretation

The files contain many UI/array methods named `push`, `remove`, `set`, and `update`. A simple regex count would incorrectly include those. Therefore this inventory lists representative confirmed Firebase mutation call sites and groups them by business record, rather than presenting misleading raw method totals. Dynamic paths and helper wrappers still require a full AST-level pass.

## Confirmed write families and representative source locations

### Customer-facing operations in `index.html`

- Booking creation: `bookings/{bookingId}` set at line 3818; customer profile update at line 3823.
- Customer support ticket creation: `supportTickets/{ticketId}` at line 4000.
- Customer cancellation: `bookings/{bookingId}` update at line 4027.
- Driver registration and identity indexes are also present in this file: driver security event push/set around 4193, index transactions around 4209 and 4224, and driver record set around 4341.
- Driver availability/location writes and removals: lines 4475, 4488, 4519, 4684, 4701.
- Driver booking acceptance and trip-state transitions: lines 4954, 4966, 4977, 4993, 5001, 5031, 5052.
- Payment and service-provider/partner writes: lines 5080, 5159, 5389, 5434, 5510.
- Company settings, public app links and configuration writes occur in the same file, including lines 5566, 5685–5686, 5716, 5794–5806, 5825, 5870, 5873–5874, 6323–6756.
- Referral and customer/driver profile writes occur around lines 7157–7249.
- Driver support resolution is also present at line 7304.

### Company/admin operations in `admin-index.html`

- Booking/customer writes and driver identity-index transactions are present around lines 4600–4605 and the corresponding driver-registration sections.
- Company controls and settings use broad writes to `settings`, `vehicleRates`, `settings/vehicleControls`, public app settings, payment settings and other paths. Examples in the file include lines 6882, 7001–7002, 7032, 7092–7123, 7168, 7181, 7410–7419, 7621–7789, and 7816–8063.
- The company file also contains customer/driver/service-provider workflows and shared referral logic, rather than a narrowly isolated company-only data layer.

### Driver operations in `driver-panel.html`

- Driver registration and uniqueness/security-index writes: lines 5484, 5500, 5515, 5633.
- Driver profile/availability and live-location writes: lines 5696, 5734, 5829, 5857, 5888, 6053, 6070.
- Driver booking acceptance, pickup/drop progress, cancellation and completion: lines 6323, 6335, 6346, 6362, 6370, 6400, 6421.
- Driver payment and service-provider registration paths are also in this file: lines 6449 and 6528.
- Shared company settings, fleet and referral mutation code is present later in the file, including lines 6882, 7001–7002, 7032, 7092–7123, 7168–7181 and 7743–8063.

## Authorization risks that must be addressed before rules are written

1. **Shared privileged code is shipped in multiple panels.** The customer and driver HTML contain code that performs company-style settings, account-status, payment, subscription, payout and other cross-role mutations. Hiding those controls is not an authorization boundary.
2. **Client-selected identifiers are not trusted.** Paths such as `drivers/{id}`, `serviceProviders/{id}`, `customers/{phone}`, `payments/{id}` and `bookings/{id}` must be authorized against a verified identity and ownership/role on every request.
3. **Multi-step financial updates are client-orchestrated.** Payment approval, wallet clearing, referral payout, subscription activation and trip settlement cannot be protected by UI checks or assumed atomic across multiple client calls. They need trusted, idempotent server-side enforcement; no such trusted issuer/financial backend is confirmed in this source snapshot.
4. **Broad parent writes are high risk.** Writes to `settings`, `drivers/{id}`, `bookings/{id}` or other parent nodes can overwrite protected child fields unless rules validate every affected child and permitted transition.
5. **A role allowlist alone is insufficient.** Rules must additionally bind UID to a server-controlled role record and enforce record ownership, allowed field changes, state transitions, and immutable audit fields.
6. **Current phone-number record keys are not proof of identity.** Phone numbers and localStorage values are client-controlled input; they must not be treated as authenticated Firebase identities.

## Target policy direction (not deployed rules)

- Default deny for all RTDB reads and writes.
- Customer: own customer profile and only their own booking/support/payment views, with customer-safe fields only; no driver KYC, driver earnings, company settings, other customers, or internal settlement data.
- Driver: own driver profile/KYC, own bookings as assigned/eligible, own wallet/payment and private earnings views; no customer private records beyond fields needed for an assigned trip, no other drivers, and no company-wide settings or management datasets.
- Service Provider: own provider profile, assigned service orders, own subscription/payment and documents only.
- Company staff: explicit server-managed permissions per company section and action; no implicit all-role access from a frontend flag.
- Sensitive transitions (registration approval, payment verification, wallet reset, subscription activation, trip settlement, account suspension/deletion, referral payout and recovery) must be performed by a trusted backend that verifies Firebase ID tokens and enforces idempotency and audit logging.

## Safe next sequence

1. Finish AST-level inventory of Firebase reads/writes and dynamic path builders in all three files.
2. Separate each panel's code delivery so a panel does not ship executable privileged handlers for other roles.
3. Establish verified Firebase Authentication identity and server-managed role mapping before relying on `auth.uid` in rules.
4. Confirm the actual deployed RTDB and Storage rules and current data shape without changing them.
5. Build emulator fixtures for anonymous, customer, driver, service-provider, and company identities; test both allowed and denied reads/writes.
6. Only then prepare a rules migration with rollback and preserve existing account/data keys. Do not deploy a deny-all or guessed schema over production.

## Release-gate status

The existing static gate is intentionally failing because authentication migration and Firebase deployment foundations are absent. The workflow run associated with commit `018d3d4b8184bb53bc6274a76569f2b99b73940a` completed with conclusion **failure**. This is a blocker signal, not evidence that production data or live Firebase rules were changed.

**Not done:** no production RTDB/Storage rules changed; no accounts or records migrated/deleted; no authentication issuer deployed; no recovery flow activated; no main-branch merge or production release.

## Follow-up literal Firebase reference scan (2026-12-29)

A repeatable dependency-free scanner was added at `scripts/inventory-firebase-refs.mjs`. It reports literal arguments passed to `.ref(...)`, occurrence counts, and source line numbers. It deliberately labels its output as a static literal-reference inventory, not an AST-complete or runtime audit.

Source snapshot scanned on `firebase-only-security-foundation`:

| Panel source | Blob SHA | Unique literal `.ref(...)` arguments | Literal call occurrences |
|---|---|---:|---:|
| `index.html` | `b71b76d4fb08d345afcd1f59ea1e1cc9f3094cbd` | 59 | 122 |
| `admin-index.html` | `4df4df30fda6c9dfbfce7a7cabfd85d5a7309669` | 55 | 131 |
| `driver-panel.html` | `184c23ef03dc8ee2f6ec5f73965f1d4a6ef14fa3` | 53 | 118 |

### Distinct literal reference candidates observed

- `.info/connected`
- `accountDeletionRequests`
- `appSuggestions`
- `areaProfitLedger`
- `bookings`
- `bookings/${activeRide.id}`
- `bookings/${bookingId}`
- `bookings/${ride.id}`
- `broadcastNotifications`
- `companyCompliance/${key}_${Date.now()}_${safeName}`
- `companyCompliance/extra_${Date.now()}_${safeName}`
- `customers`
- `driverAccidentClaims`
- `driverCommissionLedger`
- `driverEmergencyWithdrawals`
- `driverRegistrationSecurityEvents`
- `driverUniqueIndexes`
- `drivers`
- `drivers/${currentDriverId}`
- `drivers/${currentDriverId}/isOnline`
- `drivers/${currentDriverId}/liveLocation`
- `drivers/${drv.id}`
- `drivers/${found.id}`
- `drivers/${id}`
- `drivers/${p.userId}`
- `partners`
- `partners/${currentPartnerId}/works/${wid}`
- `partners/${id}`
- `payments`
- `payments/${id}`
- `payments/${payId}`
- `publicCabFund/companyPool`
- `publicCabFund/companyPool/balance`
- `publicConfig/appSettings`
- `publicConfig/appSettings/adBanners`
- `publicConfig/appSettings/appDownloadUrl`
- `publicConfig/appSettings/appLinks`
- `publicConfig/appSettings/brandName`
- `publicConfig/appSettings/forceUpdate/customer`
- `publicConfig/appSettings/globalTheme`
- `publicConfig/website`
- `referralRewards`
- `serviceOrders`
- `serviceProviders`
- `serviceProviders/${id}`
- `serviceProviders/${p.userId}`
- `settings`
- `settings/${fieldName}`
- `settings/adBanners`
- `settings/adBanners/${index}`
- `settings/appDownloadUrl`
- `settings/brandName`
- `settings/companyDocuments/${key}`
- `settings/companyExtraDocuments`
- `settings/driverCommissionEnabled`
- `settings/driverCommissionPercent`
- `settings/globalTheme`
- `settings/locationFareRules`
- `settings/miniApps`
- `settings/publicCabFundSettings`
- `settings/publicCabFundSettings/company_fund_pool_balance`
- `settings/serviceCategoryControls`
- `settings/vehicleControls`
- `settings/waGroups`
- `settings/whatsappGroups`
- `staffWithdrawals`
- `supportTickets`
- `vehicleRates`
- `visitors`

### Interpretation and next action

- Template-literal paths such as `bookings/${bookingId}` and `drivers/${id}` remain unresolved ownership relationships; the variable must be traced to its verified source and business workflow.
- Literal references to a parent (for example `drivers`, `settings`, or `payments`) do not establish that a full-collection read is necessary or safe.
- This scanner does not classify read versus write, inspect helper wrappers, resolve computed path variables, or prove deployed database contents/rules.
- Do not use this inventory to generate production Rules automatically. The next source-analysis pass must map each operation to its UI role, identity source, record owner, allowed fields, and trusted mutation requirement.
- No HTML panel, Firebase configuration, rules, production account, or production data was changed by this scan.
