# Firebase production schema and safe-security migration assessment

Assessment date: 2026-12-29  
Firebase project: `public-service-11054`  
Source: owner-provided Realtime Database JSON export and Rules screenshot. This is a read-only assessment; no production Firebase setting, record, rule, app, or deployed Worker was changed.

## Production rules observed

The supplied Rules screenshot shows root-level public read and write access:

```json
{
  "rules": {
    ".read": true,
    ".write": true
  }
}
```

This is a critical exposure. It allows unauthenticated clients to read and write database content under the current rules. Do not leave this as the target security design. Also do not flip these rules directly while the live website and apps still depend on the current access pattern: doing so can interrupt bookings, login, payments, dispatch, and other operations.

## Database areas observed in the supplied export

The export visibly contains separate areas for customers, drivers, users, service providers, providers, managers, bookings, rides, payments, subscription payments, chats, complaints, device locks/registry, driver earnings/commission ledgers, public configuration, settings, system configuration, vehicle rates, and other operational sections.

The current export demonstrates that the database is not a single uniform account table. Account-like records appear in multiple nodes and use different ID conventions and field sets. Some account records contain a `role` or `accountType`; others do not. Phone-number keys and prefixed IDs both occur. Therefore role, account identity, and ownership cannot safely be inferred from a phone number alone or from a single assumed node.

## Critical credential finding

The supplied export contains account records with a field named `password` containing plaintext-looking values, and other records without a password field. This report intentionally does not reproduce any credential, phone number, personal record, or payment identifier.

Consequences:
- Treat credentials in the export as exposed. Do not circulate or commit the raw export.
- Do not log passwords, export contents, or credential lookup results.
- Do not copy plaintext password values into the new system or frontend.
- Before implementing password verification, inspect the exact legacy credential formats and every active login path in the authoritative source. Do not guess whether values are plaintext, hashed, encrypted, or shared.
- New credentials must use a modern password hash (Argon2id preferred where runtime support and limits allow; otherwise a reviewed, appropriately configured PBKDF2/scrypt implementation) with per-account salts and server-side verification. Never compare passwords in browser code.
- The migration must avoid silently locking out legitimate users. A controlled legacy verification-and-rehash path may be designed only after the exact legacy contract is verified, and must not expose plaintext credentials to logs or client responses.

## Required architecture for the new security layer

1. Keep the current production Firebase project as the app-data system of record. Do not create a second Firebase project or a second application database.
2. Keep existing production apps, database contents, public rules, and deployed Workers unchanged while the new security layer is built and tested in isolation.
3. Implement phone + password login in a trusted Cloudflare Worker. After successful server-side credential verification, mint a Firebase custom token for a stable Firebase UID. No OTP, email login, or email verification.
4. Resolve account identity through a documented mapping of each account node and ID convention. A phone number is a login identifier, not a globally sufficient authorization identity.
5. Resolve role from trusted server-side account records and enforce role, record ownership, and section-level permissions on every API request. Never trust a role, UID, owner ID, or path supplied by the browser.
6. Verify Firebase ID tokens on protected API requests, then apply explicit allowlists for each role and operation. Default deny for unknown roles, missing mappings, ambiguous duplicate accounts, and unsupported operations.
7. Keep sensitive records and private files behind the Worker. Do not expose service credentials, database exports, password material, private storage paths, or internal settlement data to browser clients.
8. Maintain a compatibility inventory of every live website/app operation and its required read/write paths before introducing restrictive RTDB rules.
9. Create and test a separate candidate ruleset and API contract in source control. Test all role workflows, cross-role denial, unauthenticated denial, ownership checks, and failure behavior using synthetic data.
10. Plan a staged cutover only after full compatibility tests and owner approval. Preserve a tested rollback path. No production rules deployment or destructive migration is authorized by this assessment.

## Blocking evidence still required before account-login implementation

- The complete current source for every live login/register/recovery path, including Customer, Driver, Service Provider, Manager/Agent where applicable, and Company access.
- Exact field-level credential format and authoritative account-to-UID mapping for each role.
- A sanitized schema export or field inventory for each account node, with all real names, phone numbers, passwords, tokens, payment details, photos, and other personal data removed.
- The complete current Rules text (the screenshot is sufficient to identify the root-public posture, but the exact source file is still needed for a version-controlled candidate baseline).
- A complete inventory of current client reads/writes and server endpoints so rules can be tightened without breaking full service.

## Current source foundation

The branch already contains:
- Firebase custom-token signing source and synthetic-key unit tests.
- Firebase ID-token signature verification for `public-service-11054` and synthetic-key unit tests.
- A private-storage adapter with an authorization callback boundary and mocked tests.

These modules are foundations only. They do not yet implement account lookup, password verification, authoritative role resolution, API routes, or production rules. They must not be represented as a completed login or deployed security system.

## Release gate

Do not deploy restrictive RTDB rules, alter production credentials, change live Worker bindings, or switch app URLs until the complete read/write compatibility matrix passes in a separate test environment and the owner explicitly approves cutover.


## Additional sanitized structure pass from the supplied RTDB export (2026-12-29)

The attached export was inspected locally for structure only. No record values, phone numbers, passwords, personal names, payment identifiers, or image/document contents were copied into this report or source control.

### Observed root-node names

`adminSettings`, `agents`, `appBranding`, `appConfig`, `bookings`, `callHistory`, `callSessions`, `chats`, `complaints`, `counters`, `customers`, `deviceLocks`, `deviceRegistry`, `driverCancellations`, `driverCommissionLedger`, `driverEarnings`, `driverFinanceArchive`, `driverRegistrationSecurityEvents`, `driverUniqueIndexes`, `drivers`, `facilities`, `feedbacks`, `managers`, `parkingCodeRegistry`, `parkings`, `partners`, `paymentUtrIndex`, `payments`, `providers`, `publicCabApp`, `publicCabDigitalBank`, `publicCabSite`, `publicCabWebsite`, `rates`, `rides`, `rim_sessions`, `serviceOrders`, `serviceProviders`, `settings`, `shopCategories`, `shopStores`, `subscriptionPayments`, `subscription_payments`, `support_chats`, `system_config`, `team`, `users`, `vehicleRates`, `visitors`.

### Account-node structure observed in this export snapshot

Counts are snapshot counts only, not proof of current live account totals. The field lists below are unions across records in each node; they are not a guarantee that every record has every field.

- `customers`: 9 records; mixed numeric-like and prefixed keys. Union fields: `createdAt`, `deviceKey`, `firstBookingId`, `id`, `lastActive`, `lastSeenAt`, `name`, `phone`, `publicReferralCode`, `referralCode`, `source`, `updatedAt`. No `password` field appeared in these exported Customer records.
- `drivers`: 4 records; prefixed keys. Union fields include profile/vehicle/document fields, state and approval fields, wallet/earnings fields, referral fields, and `password`. The export contains 3 Driver records with a non-empty string `password` field.
- `serviceProviders`: 1 prefixed-key record. Union fields include owner/business/profile, status/subscription, document/photo, and `password` fields. Its `password` field is a non-empty string.
- `partners`: 1 prefixed-key record. Union fields include staff/role, employment/interview/joining, permissions/work access, wallet, and `password` fields. Its `password` field is a non-empty string.
- `agents`: 2 numeric-like-key records. Union fields include agent identity, approval/device state, parent relationship, wallet, and `password` fields.
- `managers`: 2 numeric-like-key records. Union fields include manager/facility identity, online state, phone, and `password` fields.
- `providers`: 1 numeric-like-key record. Union fields include provider identity, type/status, contact, and `password` fields.
- `team`: 1 prefixed-key record; its observed top-level child key is itself an object. Its precise role/login contract is not established by this structural pass.

### Authentication implications

1. This export snapshot does not establish a uniform credential contract. Customer records have no password field in the inspected snapshot, while several other role nodes do. It is unsafe to assume that all roles authenticate from their profile node or that a shared password verifier can be used without role-specific source evidence.
2. Numeric-like and prefixed keys coexist. A phone number cannot safely be treated as the record key or as a stable Firebase UID.
3. Several role-like nodes overlap in purpose or naming (`partners`, `agents`, `managers`, `providers`, `team`). The actual login screen, account provisioning path, role assignment, and current status rules must be traced for each role before any mapping is activated.
4. The snapshot includes credential-bearing fields that are non-empty strings; this pass intentionally did not inspect or reproduce their contents. Their format remains unverified and they must be treated as exposed legacy credentials. No direct comparison or automatic hash migration should be implemented from field names alone.
5. The next safe step is a source-to-schema reconciliation matrix for every login/register/recovery path, with a role-specific node/key/eligibility contract and a credential format established without copying values into GitHub. Only then can a read-only resolver and synthetic tests be implemented.

This structure pass does not authorize any production read/write, rule change, account migration, password reset, or deployment.
