# Public Cab v2 account provisioning gate

## Current verified state
- The isolated v2 D1 database was previously checked and contains no account rows.
- The `auth_accounts` table has unique constraints for `account_id`,
  `phone_e164`, and `firebase_uid`; roles are stored as a JSON array.
- Login accepts only an active D1 mapping, a valid PBKDF2-SHA256 v1 password
  record, an allowed requested role, and a Firebase UID mapping.
- Session refresh rechecks the Firebase ID token against the current D1
  account state and auth version.
- No production or legacy account records have been imported.

## Required provisioning record
Each account must be created only after an authorized, reviewed provisioning
process has verified the account owner and role assignment. The record must
contain:
- a newly generated opaque `account_id` (not a phone number);
- normalized Indian E.164 phone number;
- a unique Firebase UID created in the intended Firebase project;
- a reviewed list of allowed Public Cab roles;
- a PBKDF2-SHA256 v1 password record with a cryptographically random salt,
  32-byte derived hash, and an iteration count accepted by the verifier;
- the exact server-only account path required by the protected data API;
- active/disabled status and initial auth version.

Plaintext passwords must never be inserted into D1, exported in a CSV,
written to logs, committed to Git, or placed in frontend source. Password
hash generation must occur in a trusted backend or controlled provisioning
tool, not in a browser page that also contains legacy account data.

## Bootstrap and role safeguards
- Do not expose a public account-creation endpoint or accept a client-supplied
  role list.
- Do not bootstrap the first administrator from a frontend constant or from
  an unauthenticated HTTP request.
- The first admin must be established through a separately authorized,
  one-time operator-controlled bootstrap procedure with independent identity
  verification and audit evidence.
- Subsequent admin/manager/employee role grants must require an already
  authorized company-side workflow and explicit audit metadata.
- Customer, driver, service-provider, employee, manager, admin, applicant,
  society-owner, security-guard and flat-member role assignments must be
  independently reviewed. Never infer a role from a client route or localStorage.
- Reject duplicate phone, account ID, Firebase UID, invalid role JSON,
  inactive accounts, and mismatched account paths. Fail closed.

## Still not authorized
No user/account import, password reset, Firebase user creation, or D1 account
insert is authorized by this document. Do not read or copy legacy Firebase
account data into the new database. Obtain fresh operator-approved identity
and provisioning inputs before creating any account rows.

## Verification required before frontend migration
1. Test provisioning validation and uniqueness constraints against an isolated
   disposable D1 database.
2. Verify password hashes with positive and negative test vectors.
3. Verify all supported role mappings and cross-role denial.
4. Verify disablement and auth-version increment invalidate old sessions.
5. Verify admin bootstrap and password-reset authorization and audit trail.
6. Complete protected business-data APIs and end-to-end tests before any panel
   stops using its existing production data path.
