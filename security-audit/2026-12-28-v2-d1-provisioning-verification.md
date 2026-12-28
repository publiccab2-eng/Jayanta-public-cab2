# Public Cab API v2 isolated D1 provisioning verification — 2026-12-28

## Verified resource
- Name: `public-cab-api-v2-auth`
- D1 database ID: `576916c4-4469-47b9-b963-0b2a9b4ec9b8`
- Environment: separate API v2 authentication database, not the legacy production database.

## Migration results
Applied the repository SQL migrations:
1. `worker-v2/migrations/0001_auth_rate_limits.sql`
2. `worker-v2/migrations/0002_auth_accounts.sql`

Verified with read-only SQL:
- `auth_accounts` table exists with expected identity, role, password-hash, Firebase UID, auth-version, account-path and status columns.
- `auth_login_limits` table exists with expected rate-limit columns.
- `idx_auth_accounts_status` and `idx_auth_login_limits_updated_at` indexes exist.
- `auth_accounts` row count: **0**.
- `auth_login_limits` row count: **0**.

No user/account data, password material, phone numbers, Firebase UIDs, or operational records were imported.

## Deployed Worker binding inspection
Read-only Cloudflare settings inspection of Worker `public-cab-api-v2` confirmed:
- `AUTH_DB` is a D1 binding to the exact database above.
- Secret binding names `FIREBASE_SERVICE_ACCOUNT_JSON` and `FIREBASE_WEB_API_KEY` are configured. Their values were not retrieved.
- The Worker exists in Cloudflare. This task did not deploy a new version or modify its settings.

## What remains unverified
- The GitHub source's new `GET /v2/ready` endpoint has not been deployed to the live Worker, so no live readiness response is claimed.
- No account provisioning or Firebase user creation has occurred.
- No production API hostname/route or frontend login change has been made.
- Protected business-data endpoints and role/ownership authorization remain required before any frontend migration.

## Safety result
Only the isolated v2 D1 schema was created. Legacy production database, deployed Worker code, existing users, and production frontend were not modified.
