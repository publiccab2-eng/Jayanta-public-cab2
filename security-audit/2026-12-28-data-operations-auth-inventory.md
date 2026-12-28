# Public Cab — Data Operations and Authentication Flow Inventory
Date: 2026-12-28
Branch: security-connection-audit-2026-12-28
Scope: read-only static inspection of the current repository source files. No application source, Firebase data, rules, production DNS, or deployed production Worker was changed.

## Method and limitations
The five current branch files were fetched directly from GitHub. Counts below are lexical source-occurrence counts for Firebase Realtime Database method calls, not API endpoints, unique records, or runtime request counts. Literal path extraction captures only quoted path expressions; template-literal paths are listed where recognizable, while paths assembled dynamically, wrapped in helpers, or derived at runtime may not be fully represented. Function names are useful navigation anchors, not proof that every branch of a workflow has been traced. A source audit cannot establish deployed Firebase Rules, Storage Rules, or live data state.

## Main-panel Firebase operation counts

| File | Source bytes | Declared functions | `.ref(` | listeners `.on/.once` | `.set(` | `.update(` | `.remove(` | `.transaction(` |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| index.html | 3,413,991 | 428 | 202 | 79 | 62 | 80 | 76 | 20 |
| admin-index.html | 2,106,855 | 376 | 220 | 72 | 70 | 99 | 70 | 24 |
| driver-panel.html | 6,179,518 | 419 | 204 | 72 | 62 | 89 | 80 | 18 |
| **Total** | | **1,223** | **626** | **223** | **194** | **268** | **226** | **62** |

These raw counts differ from earlier preliminary counts because this pass fetched the exact current branch files and counted all matching source occurrences, including calls not included by the earlier narrow pattern. Do not interpret the totals as unique operations.

## Customer and shared portal — index.html
Important workflow/function anchors:
- Booking and customer: `createCustomerBooking`, `pcBuildCustomerFareReceipt`, `renderLiveCustomerRide`, `customerCancelBooking`, `pcSubmitLiveBookingComplaint`.
- Driver registration/login and ride execution also exist in this combined file: `registerDriver`, `loginDriver`, `setDriverOnlineStatus`, `startDriverLocationTracking`, `driverAcceptBooking`, `driverStartTripWithOtp`, `driverCompleteActiveRide`.
- Service provider and partner: `registerServiceProvider`, `loginServiceProvider`, `submitServiceSubscription`, `registerPartner`, `loginPartner`, `submitPartnerWork`.
- Admin/business controls are also present: `verifyAdminLogin`, `saveFleetControls`, `saveAdBanners`, `saveAppDownloadUrl`, referral and payout functions.
- Literal/dynamic RTDB path families include customers, drivers, bookings, payments, serviceProviders, partners and partner works, supportTickets, blockedDevices, driver identity indexes/security events, accountDeletionRequests, companyCompliance, settings and publicConfig/appSettings, referral booking/reward records, visitors, areaProfitLedger, staffWithdrawals, driver emergency withdrawals/accident claims/commission ledger, serviceOrders, paymentUtrIndex, appSuggestions and broadcastNotifications.

## Admin panel — admin-index.html
Important workflow/function anchors:
- Authentication/security-related: `verifyAdminLogin`, `pcAdminRefreshIdentitySecurity`, `pcAdminMarkLicenseReviewed`.
- Booking/finance: `renderAdminDashboard`, `pcAdminProcessCompletedRideFinance`, `adminMarkBookingCompleted`.
- Settings and operations: fleet controls, vehicle rates, service category controls, app links, referrals, payouts, documents, fund pool and settlement ledger.
- RTDB path families include bookings, customers, drivers, serviceProviders, partners, payments, supportTickets, blockedDevices, accountDeletionRequests, driverCommissionLedger, driverEmergencyWithdrawals, driverAccidentClaims, driverFaceChecks (in driver panel, not admin source), publicCabFund/companyPool and settlementLedger, settings/miniApps, appDownloadUrl, brand/theme, vehicle/service controls, documents/compliance, referral records, payment UTR index, serviceOrders and operational ledgers.

## Driver panel — driver-panel.html
Important workflow/function anchors:
- Driver auth and identity: `registerDriver`, `loginDriver`, `logoutDriver`, identity index reserve/release and security-event helpers.
- Availability/location/alerts: `setDriverOnlineStatus`, `startDriverLocationTracking`, `stopDriverLocationTracking`, `enableDriverBookingAlerts`, `pcBookingCategoryMatches`, `startBookingAlertSound`.
- Ride lifecycle: `driverAcceptBooking`, `driverMarkPickupReached`, `driverStartTripWithOtp`, `driverMarkDropReached`, `driverCancelActiveRide`, `driverCompleteActiveRide`, fare collection helpers.
- Driver finance: `submitDriverWalletPayment`, referral payout functions, emergency withdrawal and accident claim records.
- RTDB path families overlap with customer/admin files and include drivers, bookings, payments, service providers/partners, support, settings, app config, identity indexes, wallet/payment records, emergency withdrawals, accident claims, commission ledger, service orders, broadcast notifications and driverFaceChecks.

## Applicant portal — Public-Cab.Job.html
- Declared functions: `pcSubmitAfterAuth`, `pcApplicantLogin`, application read/track helpers.
- Uses Firebase Email/Password Auth with a synthetic phone-derived email (`createUserWithEmailAndPassword` / `signInWithEmailAndPassword`), then reads/writes `recruitment/applications`.
- This conflicts with the project requirement for phone-number-and-password login through a secure server-issued Firebase custom token, not Firebase Email/Password.
- Application source contains a base64/PDF application data flow in RTDB; this conflicts with private file storage and backend-authorized document delivery. Full upload/read path still requires deeper tracing before implementation.

## Society Gate shell — PublicCab_SocietyGate.html
- This file is primarily a portal shell. It defines role switching for owner/security/resident and embeds portal payloads in the page. No direct RTDB `.ref(` usage was detected in the shell itself.
- The embedded portal contents must be separately decoded and audited before treating the three apps as independent, secure, deployable applications. Shell-level role selection is navigation only, not authentication or authorization.

## High-priority security findings requiring code/rules verification
1. The three main panels contain 626 lexical `.ref(` calls in this pass, with substantial direct client-side reads and writes. Migrating only login while leaving unrestricted direct RTDB access would not create a secure API boundary.
2. Admin authentication is implemented in browser code in the main panel sources. Earlier targeted inspection identified hardcoded admin credential constants/client-side comparison in admin-index.html; those values are intentionally not reproduced here. This cannot be treated as server-side authentication.
3. Driver login in the combined/customer source and driver panel needs a full call-path review: client-side driver collection loading and credential comparison were previously identified. Must not rely on browser-loaded password fields.
4. Applicant auth currently uses Firebase Email/Password and synthetic email identities, contrary to the phone/password custom-token requirement.
5. Applicant PDF/base64 data in RTDB is not a substitute for private object storage with server-side per-account authorization.
6. No `firebase.json` or RTDB rules file was present in the repository file inventory. Actual deployed RTDB and Storage Rules remain unverified.
7. The main panels do not contain a complete Firebase Messaging SDK flow (no verified `getToken`, `onMessage`, or messaging service-worker registration in the inspected source); notification requirements therefore remain unverified, not complete.
8. The Society Gate shell's embedded apps require extraction and independent source/rules review.

## Safe implementation sequence
1. Finish tracing each read/write call to role, owner, data classification, and CRUD action; identify shared helpers and dynamic path construction.
2. Define a clean v2 API contract with server-issued Firebase custom tokens and strict role/record authorization; do not copy legacy Worker behavior as authoritative.
3. Design and test the fresh RTDB schema/rules and private file access in an isolated environment. Production rules and data must remain untouched until explicit cutover approval.
4. Migrate integrated workflows in batches, run static checks and browser/integration tests, and verify customer/driver/admin separation before any production routing change.
5. Keep old Worker, domain routing, existing accounts, and operational data intact until the user explicitly authorizes destructive cutover after successful verification.
