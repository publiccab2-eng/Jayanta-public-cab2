# Public Cab role-isolation verification matrix

Status: test specification only. These are required emulator/staging tests, not executed tests. No production Firebase rules or data were changed.

Target project recorded by the security foundation: `public-service-11054`.
Target roles: customer, driver, serviceProvider/worker, company owner and explicitly scoped company staff.

## Test setup requirements

- Use Firebase Local Emulator Suite or an isolated staging project with synthetic records only.
- Use synthetic Auth UIDs and role claims issued by trusted test fixtures. Never copy production users, tokens, passwords, payment details, KYC documents, or recovery codes into fixtures.
- Create at least two users for each user role (Customer A/B, Driver A/B, Provider A/B) to prove cross-account isolation.
- Seed one assigned and one unassigned booking for each driver; one assigned and one unassigned service order for each provider.
- Seed synthetic KYC, payment, wallet, earnings, emergency savings, support, settings, and company-finance records.
- Use rules-unit-testing or equivalent emulator assertions. Every test below must be run as both positive and negative assertions.

## Authentication and identity

| Test | Expected result |
|---|---|
| Unauthenticated read/write to any private path | Denied |
| Authenticated UID with no trusted role claim | Denied for all role-private paths |
| Customer A reads Customer A profile | Allowed only for approved fields |
| Customer A reads Customer B profile | Denied |
| Driver A reads Driver A profile | Allowed only for approved fields |
| Driver A reads Driver B profile | Denied |
| Provider A reads Provider B profile | Denied |
| Client attempts to write its own role, UID mapping, approval, or privilege claim | Denied |
| Forged localStorage role or record ID without valid Firebase Auth | Denied |
| Expired/revoked Firebase session | Denied on subsequent private requests |
| Disabled/suspended account attempts privileged action | Denied |

## Customer role

| Test | Expected result |
|---|---|
| Customer reads own booking and safe receipt fields | Allowed |
| Customer reads another customer's booking | Denied |
| Customer reads assigned driver's minimal contact fields for own trip | Allowed only when required by booking state |
| Customer reads driver KYC, internal earnings, wallet dues, emergency savings or commission ledger | Denied |
| Customer reads company finance, staff withdrawals, or internal payment proof | Denied |
| Customer reads own payment request status | Allowed, with private/internal fields excluded |
| Customer writes fare, driver assignment, payment approval, or server-calculated fields | Denied |
| Customer writes own support ticket within allowed schema | Allowed |
| Customer reads another customer's support ticket | Denied |

## Driver role

| Test | Expected result |
|---|---|
| Driver reads own profile and own approved KYC metadata | Allowed |
| Driver reads another driver's profile or KYC | Denied |
| Driver reads a booking assigned to their UID | Allowed for permitted trip fields |
| Driver reads unassigned booking or another driver's booking | Denied |
| Driver updates only permitted trip lifecycle fields for assigned booking | Allowed |
| Driver changes fare, assignment, customer ownership, hidden company charge, or settlement fields | Denied |
| Driver reads own transaction-wise wallet and earnings details | Allowed |
| Driver reads another driver's wallet, earnings, emergency savings, or claims | Denied |
| Driver reads Customer collection, unrelated payments, staff withdrawals, or company profit ledger | Denied |
| Driver writes own online status through approved transition | Allowed |
| Driver writes another driver's online status or approval status | Denied |

## Service Provider / Worker role

| Test | Expected result |
|---|---|
| Provider reads own profile and subscription status | Allowed |
| Provider reads another provider's profile/payment proof | Denied |
| Provider reads assigned service order | Allowed for explicitly required fields |
| Provider reads unassigned service order or ride booking | Denied |
| Provider writes permitted service-order progress | Allowed |
| Provider writes subscription approval, payment verification, or company settings | Denied |
| Provider reads driver/customer KYC, wallets, or company ledgers | Denied |

## Company permissions

| Test | Expected result |
|---|---|
| Company owner with trusted full-company claim reads authorized management records | Allowed |
| Company staff without finance capability reads finance ledgers | Denied |
| Support-scoped staff reads support queue but not KYC/payment proofs | Allowed only for support paths |
| Finance-scoped staff reads payment review paths but not unrelated KYC | Allowed only for finance paths |
| KYC-scoped staff reads assigned KYC review records but not company finance | Allowed only for KYC paths |
| Company staff attempts to self-elevate permissions | Denied |
| Company user changes immutable ownership/UID or approval fields from client | Denied |

## Storage isolation

- Unauthenticated download of private KYC, payment proof, employee document, or company file: denied.
- Customer A download of Customer B private document: denied.
- Driver A download of Driver B KYC/payment proof: denied.
- Provider A download of Provider B subscription proof: denied.
- Correct account download of its own assigned private document: allowed only for intended file path and content type.
- Company user download: capability-scoped and audited.
- Public-safe logo/app assets: readable without exposing private objects.
- Guessing an object URL or changing a file ID must never bypass ownership checks.

## Business regression checks after secure rules are ready

- Customer booking, assigned-driver contact, fare and receipt visibility remain correct.
- Hidden per-kilometre company charge and driver-private deductions remain hidden from Customer.
- Driver only receives category-matched eligible online orders.
- Driver wallet, subscription, emergency savings and earnings remain separate as specified.
- Service Provider assignment, subscription and document workflows remain intact.
- Company notifications and targeted messages do not leak across roles.
- Admin/Company document assignment is private to the exact recipient.
- Logout, session expiry, suspension, recovery, and device/browser restart do not restore access from stale localStorage.

## Release criteria

- All positive tests pass and all negative tests deny.
- No wildcard public read/write remains on private data.
- No client-provided role or ID is treated as proof of authorization.
- Storage rules are tested separately from RTDB rules.
- The three panel source files no longer include irrelevant privileged listeners/modules.
- Existing account UID mapping and rollback plan are reviewed before any production change.
- The static security release gate reports zero blockers for the implemented scope.
- Production rollout remains blocked until the trusted issuer/recovery runtime is compatible with the no-paid-services requirement and the owner explicitly authorizes cutover.

## Current CI baseline (2026-12-29)

The latest `Public Cab security release gate` run for commit `018d3d4b8184bb53bc6274a76569f2b99b73940a` failed. The audit reported 19 blockers:
- 15 client-auth blockers (five each across Customer, Company and Driver HTML): Firebase Auth SDK, custom-token sign-in, removal of client-side plaintext password comparison, removal of localStorage identity marker, and password reset/change flow.
- 4 foundation blockers: `firebase.json`, `database.rules.json`, `storage.rules`, and trusted token issuer source.

This is expected at the current planning-only stage. It is not a production deployment result and does not mean existing live rules were tested.

## Explicitly not done

No emulator tests were executed; no production rules, users, records, files, or settings were read or modified; no secrets were used; no production release is claimed.


## Latest strict CI result (2026-12-29, run 52461057188)

Commit: `63c488ec1693a858c97f1793a2d64a82c283cabe`. The strict static gate completed and failed with **17 blockers**. The following checks passed: all three panel source configurations target Firebase project `public-service-11054`; Customer Login exists; Customer self-registration UI is absent; Driver Login and Registration entry points exist. The following remain blocked: Firebase Auth SDK and Custom Token sign-in in each panel; removal of client-side password comparison and legacy localStorage identity markers in each panel; Company Recovery Code / Forgot Password UI; `firebase.json`; `database.rules.json`; `storage.rules`; and trusted token issuer source.

This is a static source check only. It does not verify deployed Firebase project settings, live rules, Auth users, emulator behavior, or production data. No production changes were made.
