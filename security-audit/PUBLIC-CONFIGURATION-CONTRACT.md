# Public Cab — public configuration contract (design gate)

Status: DESIGN / SOURCE-AUDIT ONLY. This file does not claim that the contract is implemented or deployed.

## Security boundary

The public website and unauthenticated app bootstrap may read only a dedicated public projection. They must not read the legacy `settings` root, role records, staff data, payment records, booking records, driver records, or any company-private configuration.

Proposed root: `publicConfig/website` (or a separately approved `publicConfig/appSettings/publicProjection` child). The exact final path must be selected once and used consistently. Do not publish both roots as broad-readable aliases.

## Public fields allowed after review

| Field | Purpose | Constraints |
|---|---|---|
| `brandName` | Public brand display | Must display Public Cab in user-facing company branding |
| `logoUrl`, `bannerUrl` | Public assets | HTTPS URL only; no private storage tokens or internal paths |
| `customerAndroidUrl`, `driverAndroidUrl` | Android download links | HTTPS allow-listed destination |
| `customerIosUrl`, `driverIosUrl` | iOS links | HTTPS allow-listed destination; optional |
| `societyOwnerAppUrl`, `societyGuardAppUrl`, `societyMemberAppUrl` | Society Gate downloads | HTTPS allow-listed destination; optional |
| `jobApplicationUrl` | Recruitment entry point | HTTPS allow-listed destination |
| `maintenanceMode` | Public maintenance notice | Boolean; must not be inferred from network failure |
| `supportPhone`, `supportWhatsApp` | Public contact channels | Company-approved contact only |

## Never publish in this projection

- Payment gateway credentials, UPI/bank verification secrets, private WhatsApp group links.
- Driver/customer/staff phone lists, identities, KYC, passwords, authentication metadata.
- Fare formulas, hidden per-kilometre charges, driver earnings, commission ledgers, wallet balances.
- Payment UTRs, proof files, withdrawal requests, recruitment/private employee documents.
- Internal subscription controls, fraud signals, staff permissions, audit records.
- Private Storage download tokens or service-account material.

## Source findings that require migration

- The customer/public code reads `publicConfig/appSettings` and `publicConfig/website`.
- The Company and Driver code also reads/writes legacy `settings` keys for brand, theme, banners, app URLs, share links, policy content, subscription settings, WhatsApp groups, and financial controls.
- The three panels share large legacy HTML files and contain broad listeners. A public-only rule on the current `settings` root would be unsafe; a blanket denial could also break authenticated company/driver workflows.
- The current clients do not yet demonstrate a complete public projection contract. No production rule should be deployed until every public field consumer and privileged writer has been migrated.

## Required migration sequence

1. Inventory each field read by unauthenticated visitors versus authenticated company/role panels.
2. Create a server-controlled projection writer that copies only allow-listed public fields from private company settings. Do not let browsers write the public projection directly.
3. Update website/app bootstrap readers to use only the projection; remove fallback reads to private `settings`.
4. Update download/job links to use exact centrally configured fields; no default URLs.
5. Add automated tests proving unknown/private fields never enter the projection.
6. Test anonymous read succeeds only for the projection and anonymous writes fail; customer/driver roles cannot read private company settings; company roles can update only authorized private settings through trusted authorization.
7. Deploy rules only after production rules are exported, reviewed, backed up, and rollback steps are prepared.

## Release tests

- [ ] Anonymous read of approved public projection only.
- [ ] Anonymous write denied.
- [ ] Anonymous read of `settings`, `drivers`, `customers`, `bookings`, `payments`, `serviceProviders`, `partners`, `supportTickets`, `staffWithdrawals`, and all private document metadata denied.
- [ ] Driver/customer cannot read company-private settings or other users' records.
- [ ] Company staff access is role- and permission-scoped.
- [ ] Missing URL remains empty; no hard-coded/default app or job URL.
- [ ] Runtime offline/network errors do not trigger maintenance mode.
- [ ] Projection update is atomic, audited, and idempotent.

## Explicit non-actions

No Firebase Rules, production database values, user accounts, Storage objects, or deployed hosting configuration were changed while preparing this contract. The actual deployed Firebase Rules and live schema still require an authorized Firebase Console/CLI export before implementation.
