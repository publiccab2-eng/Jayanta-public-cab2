# RTDB Write-Path Inventory — Active Panel Source Audit

**Scope:** only the two active application files: `index.html` (Customer, Driver and Service Worker experiences) and `admin-index.html` (company control panel). `driver-panel.html` and `driver-index.html` are unused placeholders and are deliberately excluded from implementation and security audit scope.

This is a static source inventory, not a live database schema, deployed-rules audit, or proof that any write currently succeeds.

## Files inspected

| Active file | Source lines | Blob SHA |
|---|---:|---|
| `index.html` | 10,884 | `b71b76d4fb08d345afcd1f59ea1e1cc9f3094cbd` |
| `admin-index.html` | 10,555 | `4df4df30fda6c9dfbfce7a7cabfd85d5a7309669` |

## Confirmed write families

### `index.html` — customer, driver and service-worker workflows

- Customer booking creation, customer profile update, support-ticket creation and cancellation.
- Driver registration, security events, uniqueness indexes, driver profile, availability and live-location writes.
- Driver booking acceptance and trip-state transitions.
- Payment, service-provider/partner workflows, referral and customer/driver profile updates.
- Shared settings, public app links/configuration and support-resolution paths are also present in this same active file.

Representative source locations recorded in the earlier pass: booking/support around lines 3818–4027; driver registration/indexes around 4193–4341; availability/location around 4475–4701; trip transitions around 4954–5052; payment/provider workflows around 5080–5510; settings/configuration around 5566–6756; referral/profile around 7157–7304. Dynamic path builders still require full tracing.

### `admin-index.html` — company control panel

- Booking/customer and driver identity-index workflows.
- Company controls and broad writes to `settings`, `vehicleRates`, vehicle controls, public app settings and payment settings.
- Customer, driver and service-provider workflows and shared referral logic are also present.

Representative source locations from the earlier pass include lines 4600–4605, 6882, 7001–7002, 7032, 7092–7123, 7168, 7181, 7410–7419, 7621–7789 and 7816–8063.

## Authorization risks

1. **Privileged handlers are present in shared frontend code.** Customer/driver-facing code in `index.html` must not be trusted to authorize company settings, account status, payment, subscription, payout or cross-role mutations.
2. **Client-selected identifiers are untrusted.** Paths involving drivers, service providers, customers, payments and bookings must be checked against verified identity, role and ownership on every request.
3. **Financial state changes need trusted execution.** Payment approval, wallet clearing, referral payout, subscription activation and trip settlement require server-side validation, idempotency and audit logging.
4. **Broad parent writes can overwrite protected children.** Rules must validate changed fields and allowed state transitions, not merely allow a role to write a parent node.
5. **Phone numbers and localStorage are not authentication.** Bind Firebase UID to a server-controlled role/identity record.

## Target policy direction — not deployed

- Default-deny RTDB and Storage access until the exact data shape and authorization matrix are verified.
- Customer: own profile and customer-safe views of own bookings/support/payment only.
- Driver: own driver profile/KYC, eligible assigned bookings, own wallet/payment and private earnings only.
- Service Provider: own profile, assigned service orders, subscription/payment and documents only.
- Company staff: explicit server-managed permissions per section and action.
- Sensitive transitions must be performed by a trusted backend that verifies Firebase ID tokens and enforces authorization, idempotency and audit logging.

## Safe next sequence

1. Complete AST-level read/write inventory for the two active files, including dynamic paths and helper wrappers.
2. Trace each operation to its actual role, verified identity source, owner, allowed fields and state transitions.
3. Establish Firebase Authentication identity and server-managed role mapping before relying on `auth.uid` in rules.
4. Inspect deployed RTDB/Storage rules and current data shape without changing production.
5. Build emulator fixtures for anonymous, customer, driver, service-provider and company identities; test allowed and denied access.
6. Prepare a reviewed rules migration with rollback. Preserve existing account and data keys.

## Release status

No production RTDB/Storage rules, account records or production data are changed by this inventory. No authentication issuer deployment, recovery activation, main-branch merge or production release is implied. The static release gate remains the source of truth for unresolved blockers.

## Explicit exclusions

The repository's `driver-panel.html` and `driver-index.html` files are not active role panels. Do not use them as implementation targets or include them in the security gate merely because they exist in the repository.
