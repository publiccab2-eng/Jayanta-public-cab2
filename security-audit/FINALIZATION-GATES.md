# Public Cab — finalization work gates

This document tracks the four integrated workstreams required before a safe handover. It is a status record, not a claim that implementation or deployment is complete.

## Workstream 1 — Authentication and authorization
- [x] Baseline audit script added for the three current HTML panels.
- [x] CI workflow added to report legacy security patterns.
- [ ] Replace browser-side password comparisons with server-issued Firebase Custom Tokens.
- [ ] Remove localStorage identity markers as proof of authentication.
- [ ] Enforce role, record ownership, and least-privilege access on every backend request.
- [ ] Verify password reset/change for every role.

## Workstream 2 — Firebase data and file security
- [ ] Inventory actual production Realtime Database and Storage rules without changing them.
- [ ] Map current data paths to customer, driver, service-provider, staff, and public scopes.
- [ ] Prepare tested RTDB and Storage rules against the verified schema.
- [ ] Verify private KYC, payment proof, recruitment, and employee documents.
- [ ] Test public website access is restricted to the dedicated public configuration path.

## Workstream 3 — Panel and business workflow integration
- [ ] Verify customer, driver, company, and service-provider workflows against the master requirements.
- [ ] Verify all company-managed links target the correct destination in every panel/app.
- [ ] Verify wallet, fare visibility, payment review, recruitment lifecycle, document assignment, and manual WhatsApp flows.
- [ ] Verify responsive behavior at phone, tablet, laptop, and desktop sizes.

## Workstream 4 — Android apps, release tests, and handover
- [x] Verify current Customer and Driver Android source revisions in `publiccab2-eng/publiccab-customer-android` (main commit `f9b31af52906469b01aef45a28dc06f9b31c560a`).
- [ ] Implement and test required WebView permissions, trusted-origin bridges, notifications, downloads, location, and native back behavior.
- [x] Build both Customer and Driver debug/release APKs and release AABs; GitHub Actions run `52268824695` passed both matrix jobs, including unit tests, signing verification, and artifact upload. Artifacts `18037119419` (Customer) and `18040210454` (Driver) are available until 2027-01-27.
- [ ] Run end-to-end role isolation and regression tests.
- [ ] Produce final source package, build artifacts, and deployment/handover notes.

## Newly verified Android build evidence (2026-12-28)
- Customer and Driver Android source are in the separate private repository `publiccab2-eng/publiccab-customer-android`; both use Firebase project `public-service-11054`.
- GitHub Actions run `52268824695` completed successfully for both matrix jobs. Unit tests, debug/release APK builds, release AAB generation, signature verification, and artifact upload all passed.
- This verifies the Android build pipeline at that commit only; it does not certify live website configuration, runtime device behavior, Play Store publication, or the other Public Cab web/backend workstreams.

## Current verified blockers
1. The inspected HTML files still use client-side password comparisons; Firebase Auth SDK and `signInWithCustomToken` were not found in those files.
2. The repository root did not contain `firebase.json`, `database.rules.json`, or `storage.rules` at the time of inspection.
3. No Firebase management connector is currently exposed in the connected tool list, so deployed Firebase rules and auth configuration cannot be read or safely changed from this session.
4. Android build output is verified separately in `publiccab2-eng/publiccab-customer-android`; the remaining Android blocker is runtime feature/device verification.

## Safety constraints
- Keep Firebase project `public-service-11054`; do not create a second Firebase project.
- Do not deploy new rules over production rules until current rules and data paths are inspected and a rollback plan is prepared.
- Do not place service-account credentials or signing secrets in source control or browser code.
- Do not activate paid billing or incur charges without explicit authorization.
- Do not use Cloudflare or Supabase as the Public Cab backend.
- Do not mark a workstream complete until source changes and the relevant tests/builds have passed.

## Firebase RTDB schema inventory — source-only (2026-12-28)

The legacy HTML clients directly access the following top-level RTDB paths. This is an observed client-path inventory, not a claim that each path is present in production data:

- Identity and role records: `customers`, `drivers`, `serviceProviders`, `partners`.
- Trip workflow: `bookings`.
- Payment and settlement: `payments`, `referralRewards`.
- Company configuration: `settings`, `vehicleRates`, `publicConfig`.
- Driver registration/index/security support: `driverUniqueIndexes`, `driverRegistrationSecurityEvents`.
- Other operational paths observed include `accountDeletionRequests` and role-specific nested work/location/status fields.

The clients also perform broad collection reads (including full `drivers`, `customers`, `bookings`, `serviceProviders`, and `partners` snapshots) and then filter in browser code. This is not compatible with least-privilege role isolation. Do not write a guessed allow-list RTDB ruleset against these paths: exact read/write needs, ownership keys, booking participant relationships, public fields, and trusted mutation boundaries must first be mapped for every panel.

## Latest strict CI result

- Run `52354551303` on commit `d8494b9b6a5e3371142913c21666ac04d13ccede` failed at the strict security gate as expected.
- The log reports 19 blockers: 5 missing/unsafe authentication checks in each of three panels (15), plus missing Firebase CLI config, RTDB rules, Storage rules, and trusted token issuer (4).
- The CI failure is a genuine security hold, not a broken runner. Keep strict mode enabled; do not weaken or skip these checks.
- Android build success is separately recorded and does not clear these web/backend blockers.

### Detailed client path divergence discovered

A read-only scan of literal RTDB `.ref(...)` calls in all three HTML clients found:
- Shared broad roots: `customers`, `drivers`, `bookings`, `serviceProviders`, `partners`, `payments`, `settings`, `vehicleRates`, `areaProfitLedger`, `driverAccidentClaims`, `driverEmergencyWithdrawals`, `driverRegistrationSecurityEvents`, `driverUniqueIndexes`, `referralRewards`, `serviceOrders`, `staffWithdrawals`, `supportTickets`, `visitors`, `accountDeletionRequests`, and `companyCompliance`.
- The public/customer client reads public configuration under `publicConfig/appSettings` and `publicConfig/website`, while the Company and Driver clients also use legacy `settings/*` keys such as `settings/appDownloadUrl`, `settings/brandName`, `settings/globalTheme`, and `settings/adBanners`.
- Company-only financial/config paths observed include `driverCommissionLedger`, `publicCabFund/companyPool`, and `settings/publicCabFundSettings`.
- These findings establish that the clients currently disagree on the public configuration namespace. Do not simply redirect all reads or expose the whole `settings` node: define a deliberately public projection and update every consumer only after key-by-key parity tests.
- Template paths containing runtime IDs (for example `drivers/${id}`, `bookings/${bookingId}`, `serviceProviders/${id}`) were observed; their ownership and participant checks are not inferable from the path strings alone.
- This source inventory does not reveal the deployed RTDB/Storage rules or actual production records. No rules were changed.

## Role and configuration ownership map — static source pass (2026-12-28)

This is a proposed review map from literal client references, not an authorization policy and not evidence of deployed rules.

| Data path | Observed consumers | Required target scope before rules are authored |
|---|---|---|
| `customers` | Public/customer client, Company client, Driver client | Customer self-record; Company privileged support scope; Driver must not read the customer collection |
| `drivers` | All three clients | Driver self-record; Company privileged scope; Customer receives only explicitly public assigned-driver fields through booking projection |
| `bookings` | All three clients | Customer/driver participant-only booking view; Company operational scope; enforce participant identity on every child and mutation |
| `serviceProviders` | All three clients | Provider self-record; Company privileged scope; other roles only minimal assigned-work fields |
| `partners` | All three clients | Partner self-record and assigned work; Company privileged scope; no cross-partner reads |
| `payments` | All three clients | Submitter-owned status only; Company review scope; proof metadata/files private; no cross-user payment reads |
| `settings` | All three clients, with many legacy subpaths | Company-private by default; expose only explicitly public projections, never the full node |
| `publicConfig/appSettings`, `publicConfig/website` | Public/customer client; some Company writes | Dedicated public-readable projection; privileged writes only through trusted Company authorization |
| `driverEmergencyWithdrawals`, `driverAccidentClaims` | Driver and Company clients | Exact driver ownership plus Company review scope |
| `driverCommissionLedger`, `areaProfitLedger`, `publicCabFund/companyPool` | Company client; some financial listeners in other clients | Company-only financial data; do not expose to customers or unrelated drivers |
| `staffWithdrawals`, `companyCompliance`, `accountDeletionRequests` | Company and some other clients | Private, record-scoped access; validate actual intended workflow before migration |
| `supportTickets`, `broadcastNotifications`, `appSuggestions` | Multiple clients | Split public/recipient/author/company views; avoid collection-wide reads |
| `vehicleRates`, `settings/vehicleControls`, `settings/serviceCategoryControls` | Multiple clients | Public-safe read projection only for fields needed to calculate/display services; Company-only writes |

### Explicit configuration namespace reconciliation

The public/customer client reads `publicConfig/appSettings` and `publicConfig/website`, while the Company and Driver clients still read or write legacy `settings/appDownloadUrl`, `settings/brandName`, `settings/globalTheme`, `settings/adBanners`, and `settings/waGroups`. The Company client also reads/writes `settings/miniApps`; the public/customer client reads `publicConfig/appSettings/appLinks`.

Do not automatically copy all of `settings` into `publicConfig`. The migration needs a field-level allow-list and parity tests:
- Public candidates: brand/logo/banner/theme assets, explicitly published app download URLs, job application URL, public support contact, and public website content.
- Private by default: wallet/subscription thresholds, commission settings, company fund settings, staff settings, compliance documents, payment review data, WhatsApp internal groups, and all account/operational records.
- Every app download / mini-app / job URL must be manually configured; do not insert default destination URLs.
- The public client must consume only the published projection and must never gain access to Company settings.

### Safe next implementation gate

Before a deployable ruleset or authentication rewrite:
1. Inspect the exact login/registration/logout flows and identity keys for every role.
2. Identify all reads/writes performed inside each listener and transaction, including dynamic child paths and query constraints.
3. Define server-verified UID-to-role-to-record ownership mapping without exposing plaintext passwords.
4. Design migration that preserves current users and offers a controlled password re-enrolment/reset path; do not silently hash/move passwords without a verified credential scheme.
5. Add emulator tests for customer/customer, driver/driver, provider/provider, Company, and public anonymous access.
6. Obtain a read-only export/inspection of current deployed RTDB and Storage rules before proposing any production replacement.

## Public configuration and role-access mapping — verified source review (2026-12-29)

### Configuration consumers and writers observed
- Public/customer client subscribes to `publicConfig/appSettings` and `publicConfig/website`; its public website listener consumes `website.headline`, `website.subheading`, `website.assets`, `website.services`, and `website.downloads.customer`.
- Company panel writes/reads legacy configuration paths including `settings/appDownloadUrl`, `settings/brandName`, `settings/waGroups`, `settings/globalTheme`, `settings/adBanners`, and other `settings/*` controls.
- Driver panel also contains legacy company configuration consumers, including app download URL, brand name, global theme, and ad banners.
- The public app settings listener writes/reads `publicConfig/appSettings/adBanners`, while Company/Driver banner management uses `settings/adBanners`. This is a concrete split-brain configuration path requiring an explicit migration/compatibility plan.
- Do not change these paths by blind global replacement. Preserve manual Admin/Company configuration (no hard-coded default download URLs); define a versioned public projection and test each field's source, writer, and consumers before cutover.

### Role and authentication risks confirmed in current HTML
- Customer-facing `index.html` driver, service-provider, and partner login functions compare submitted passwords with password fields on objects already loaded into browser memory. These are not trusted authentication boundaries.
- `admin-index.html` and `driver-panel.html` also retain legacy password comparison flows; driver panel has additional newer asynchronous login code but still performs a browser-side lookup.
- Browser `localStorage` is used for location-search caching as well as role/session markers. Remove only identity/session markers as part of auth migration; do not indiscriminately remove harmless location cache.
- The clients subscribe to broad roots such as `drivers`, `customers`, `bookings`, `serviceProviders`, and `partners`, then filter records in the browser. Rules cannot safely grant these broad reads to all authenticated users. Query redesign and server-authorized role-specific reads are prerequisites.
- Public website access must be limited to the public projection only; do not grant unauthenticated access to the legacy `settings` root.

### Cutover prerequisites (not yet completed)
1. Obtain a read-only export/snapshot of the current deployed RTDB and Storage Rules for project `public-service-11054`, plus a restorable backup and staging test plan.
2. Map each panel's read/write operations and the data ownership keys for customer, driver, service provider, partner, staff, and company roles.
3. Implement trusted phone/password credential verification and Custom Token issuance in a server-side Firebase environment; do not store service-account secrets in the repo or browser.
4. Migrate existing password records without exposing or bulk-resetting live credentials; test representative accounts in staging.
5. Replace broad collection listeners with scoped reads and authorized server mutations; then add RTDB/Storage Rules matching the verified queries.
6. Run cross-role negative tests (customer cannot read another customer's data; driver cannot read another driver's KYC/wallet; service provider cannot read unrelated providers; staff permissions are scoped; public visitor reads only the published config projection).
7. Only after passing tests and rollback rehearsal, request explicit approval for production cutover.

## Android runtime source review (2026-12-29)

Reviewed the Customer and Driver manifests and MainActivity / messaging-service sources in `publiccab2-eng/publiccab-customer-android` (read-only; no Android source was changed in this review).

### Present in source
- Both manifests declare Internet, fine/coarse location, Android 13+ notification, camera, and foreground-location service permissions.
- Both apps register Firebase Messaging services and a notification channel.
- Both MainActivity implementations contain WebView file chooser support, camera permission handling restricted to an allowed host, geolocation permission handling, HTTPS host checks, and native back navigation.
- Both apps read published URL configuration and show Maintenance Mode when the configured URL is blank; HTTP/network/SSL main-frame failures route to an internet error UI.
- Customer and Driver source contain native bridge interfaces and download support initialization.

### Runtime verification still required
- No physical-device or emulator interaction test was performed in this source review. Manifest declarations and source methods do not prove runtime permissions, file picker behavior, camera capture, notifications, downloads, or location are working on target devices.
- Verify that the native bridge is exposed only to trusted HTTPS origins and that every bridge method independently validates caller context and input. A WebView host allow-list alone is not sufficient if untrusted frames can access a JavaScript interface.
- Verify configured URL parsing rejects non-HTTPS URLs, user-info, unexpected ports, lookalike subdomains, and malformed URLs; ensure saved-page restoration cannot escape the configured host allow-list.
- Verify both apps show the exact required Bengali internet error: `ইন্টারনেট সংযোগে সমস্যা। অনুগ্রহ করে ইন্টারনেট সংযোগ ঠিক করুন।`
- Verify Customer UI remains unchanged and Driver safety reminder remains present in the rendered UI.
- Verify push token registration and backend association are authenticated, per-installation, revocable, and do not rely on client-supplied role claims. Source review found FCM token persistence; backend delivery authorization was not verified.
- Run Android 12/13/14+ device tests for permission denial/regrant, process death, app minimize/restore, file selection cancellation, camera permission cancellation, location foreground-service restrictions, and notification channel behavior.

No APK was installed on a device and no production app or Firebase configuration was changed by this review.

## Latest continuation checkpoint — 2026-12-29

- Rechecked the latest commit on `firebase-only-security-foundation`: `b97cf68feb6741786856355b361efc1f0bdd7e2f`.
- The audit script's malformed comment/newline was corrected in that commit so the legacy localStorage identity-marker check is parsed and executed as intended.
- GitHub Actions run `52462490323` completed with **failure** at the strict gate. This is the expected security hold, not a runner/setup failure.
- The run reported **19 blockers**: Firebase Auth SDK, Custom Token sign-in, client-side password comparison, and legacy identity marker findings in each of the three panels (12); embedded Company credentials in `admin-index.html` and `driver-panel.html` (2); missing Company Recovery Code/Forgot Password flow (1); and missing `firebase.json`, `database.rules.json`, `storage.rules`, and trusted token issuer source (4).
- The same run passed the static Firebase project consistency check: all three panels name `public-service-11054`. This is source evidence only, not a live-project verification.
- No authentication, HTML panel, production database, Firebase rules, or live account was changed in this continuation.

### Next safe implementation gate

The authentication path inventory confirms the existing customer and driver credentials are read/compared by browser code and legacy account records are keyed by phone in several flows. A secure Custom Token issuer cannot be implemented safely until the trusted runtime and existing credential/UID mapping are verified. The recorded Firebase-only + Spark/free-tier requirement rules out deploying Cloud Functions/Cloud Run under the currently documented constraints; Cloudflare/Supabase and a second Firebase project are also disallowed. Therefore do not add a fake issuer, public password verifier, guessed rules, or placeholder production auth code.

Continue with read-only source mapping and local/emulator test preparation only. A trusted runtime decision and sanitized Firebase project exports (Auth UID metadata, deployed RTDB/Storage rules, and schema/ownership mapping) are required before authoring deployable rules or changing login flows. Production cutover remains blocked and requires explicit authorization after tests and rollback rehearsal.
