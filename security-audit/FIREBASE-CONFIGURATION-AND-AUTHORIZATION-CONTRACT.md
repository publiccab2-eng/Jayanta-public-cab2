# Public Cab Firebase Configuration and Authorization Contract

Status: source design / NOT deployed. Firebase project: public-service-11054.

## 1. Non-negotiable deployment boundary
- This contract does not assert that production RTDB or Storage rules have been inspected.
- Do not deploy rules, migrate records, or change authentication until the deployed schema and current rules are exported, reviewed, backed up, and a rollback plan is approved.
- Do not expose credentials, payment account data, internal company settings, staff data, or private operational records through public reads.
- Firebase project `public-service-11054` remains the identity and application-data system of record for Authentication and Realtime Database. Firebase Storage is not activated. Use the existing Supabase project for private object storage only, mediated by the trusted Cloudflare Worker; do not introduce D1, Supabase Postgres as an application database, R2, or another provider.

## 2. Public configuration projection
The website and unauthenticated app bootstrap may read ONLY:
\`publicConfig/appSettings\` and \`publicConfig/website\`, after the exact allowed child keys have been confirmed.

Proposed public keys (each key requires product-owner review before migration):
- brandName
- logoUrl
- websiteBannerUrl / approved ad-banner projection
- appLinks / appDownloadUrl (only published download destinations)
- jobApplicationUrl (published application destination)
- globalTheme (strictly visual tokens; no arbitrary executable content)
- forceUpdate/customer and other explicitly public release metadata

Never publish the complete legacy \`settings\` node. Never publish:
- payment UPI/bank credentials or gateway secrets
- staff, admin, or company account credentials
- commission, fund pool, profit ledger, wallet, settlement, or internal fare values
- KYC, payment proofs, private documents, user records, phone/password fields
- internal controls or operational flags not explicitly approved for public disclosure

## 3. Legacy client-path inventory (observed source references only)
Common operational roots observed in the three legacy clients:
\`customers\`, \`drivers\`, \`bookings\`, \`serviceProviders\`, \`partners\`, \`payments\`, \`settings\`, \`vehicleRates\`, \`areaProfitLedger\`, \`driverAccidentClaims\`, \`driverEmergencyWithdrawals\`, \`driverRegistrationSecurityEvents\`, \`driverUniqueIndexes\`, \`referralRewards\`, \`serviceOrders\`, \`staffWithdrawals\`, \`supportTickets\`, \`visitors\`, \`accountDeletionRequests\`, \`companyCompliance\`.

Additional Company-only-looking references observed:
\`driverCommissionLedger\`, \`publicCabFund/companyPool\`, \`settings/publicCabFundSettings\`.
These names are not proof of production existence or complete authorization semantics.

## 4. Role and ownership matrix — policy target, not deployed rules
- Public/unauthenticated: read only explicitly approved public configuration projection. No operational writes.
- Customer: read/update own customer profile fields only; read own bookings and customer-visible receipt projection only; create own booking/support request through trusted validation. Never read driver KYC, other customers, company records, internal fare settlement, or driver earnings.
- Driver: read/update own permitted profile and online state; read only bookings assigned to that driver and driver-visible trip/earnings projection; read own wallet/payment history. Never enumerate all customers/drivers, other drivers' records, company ledgers, or other users' payment proofs.
- Service Provider: access only own provider profile, assigned service orders, own subscription/payment state, and permitted work records.
- Partner: access only own partner profile, assigned work, and authorized payout/commission projection.
- Company staff: access only records and operations granted by explicit server-side staff permission, with audit logging. No browser-side role flag is sufficient.
- Privileged operations: wallet settlement, payment approval, subscription activation, staff/role assignment, commission/fund adjustments, document assignment, and destructive actions must be trusted-server operations with idempotency and audit trails.

## 5. Required identity migration
- Phone number + password remains the user-facing login; no OTP, Gmail, or email verification requirement is introduced.
- Never compare stored passwords in browser code or store plaintext passwords.
- Trusted issuer validates phone/password against a secure password hash, account status, and authoritative role mapping, then issues Firebase Custom Token with immutable uid and minimal role claims.
- Firebase Auth SDK signs in using signInWithCustomToken.
- Remove localStorage identity markers as authentication proof. Use Firebase Auth persistence and server-verified claims.
- Preserve existing account UIDs and user records where safely mappable; do not silently create duplicate accounts or reset all passwords.
- Password migration needs a secure one-time migration/rehash flow. If existing records contain plaintext passwords, treat them as compromised legacy data: migrate through a trusted backend, never return hashes/passwords to clients, and plan removal only after verified successful migration and explicit approval.
- Password reset/change must be server-authorized and must not rely on public email reset flow.

## 6. Required data model changes before rules
- Create explicit customer-safe booking/receipt projections separate from internal booking/settlement data.
- Create explicit driver-owned earnings/wallet projections separate from company ledger and other drivers.
- Normalize owner uid and participant uid fields only after inspecting actual records and all write paths.
- Replace broad collection listeners with per-user, assigned-booking, or server-produced query projections. Realtime Database rules cannot safely filter arbitrary records after a broad read.
- Define public configuration allow-list with schema validation and controlled company writes.

## 7. Storage authorization target
- Public brand assets: read-only public bucket prefix, company-only writes.
- Customer uploads: owner-only upload/read, with content type/size validation and controlled moderation.
- Driver KYC: owning driver and specifically authorized reviewers only.
- Payment proof: uploader and authorized payment reviewers only; deletion of the file must retain hashed transaction identifier, decision metadata, and audit event.
- Recruitment and employee documents: exact assigned applicant/employee and authorized company staff only.
- Never expose a bucket-wide listing or public read for private prefixes.

## 8. Required validation before production
- Emulator tests for unauthenticated, customer A/B, driver A/B, service provider, partner, and staff roles.
- Negative tests for cross-user reads/writes, broad root reads, guessed IDs, forged role claims, stale/disabled accounts, and Storage path traversal.
- Business regression tests for fare visibility, unified wallet, 0% driver commission, emergency savings separation, payment idempotency, subscription lifecycle, recruitment documents, manual WhatsApp, and app links.
- Verify the public website can read only the approved public projection.
- Production rollout requires a backup, staged deployment, monitoring, rollback plan, and explicit authorization.

## 9. Blockers requiring external access/approval
- Export/read current deployed RTDB and Storage rules and inspect Firebase Auth users/settings for project public-service-11054.
- Verify actual data schema and representative sanitized records without exposing personal data.
- A trusted token issuer requires a supported trusted server runtime. Do not enable paid billing or deploy paid resources without explicit approval.
- Obtain any fresh secrets only through an approved secret manager or secure deployment configuration, never chat or frontend source.
