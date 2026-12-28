# API v2 authentication implementation — integration gate

## Implemented source modules
- `src/auth/credentials.js`: Indian phone normalization, password policy,
  PBKDF2-SHA256 v1 verification and resolved-account role checks.
- `src/auth/firebase-custom-token.js`: RS256 Firebase custom-token signing
  using Web Crypto and Firebase Identity Toolkit custom-token exchange.
- `src/auth/login-service.js`: dependency-injected phone/password login flow.
  It fails closed when account mapping, service-account credentials, or the
  Firebase Web API key are unavailable.

## Required repository adapter contract
The login service intentionally does not guess a database path. Implement
`repository.findLoginAccount({ phone, role })` so it returns exactly one
account record or null, never a broad account list. The returned record must
include:
- `active: true`
- `phone`: normalized E.164 phone number
- `role` and/or `roles`
- `passwordScheme`, `passwordSalt`, `passwordHash`,
  `passwordIterations`
- `firebaseUid`, `authVersion`, `accountId`, `accountPath`

The adapter must enforce unique phone/role mapping and must not allow a caller
to select arbitrary account paths or UIDs.

## Required rate-limit adapter contract
Implement an atomic `rateLimiter.consume({ phoneHash, ipHash })` operation.
Use a shared durable backend counter with expiry and a bounded retry/lock
policy. In-memory Worker state is not sufficient across isolates. Never store
raw phone numbers or IP addresses in rate-limit keys.

## Required Worker bindings
- `FIREBASE_SERVICE_ACCOUNT_JSON` (already present on isolated v2 Worker)
- `FIREBASE_WEB_API_KEY` (not currently present; must be configured before
  login can exchange Firebase custom tokens)

The service-account JSON and API key must never be returned by an endpoint,
written to logs, or placed in frontend code. The Firebase project ID is
checked against `public-service-11054`.

## Security and deployment boundary
- No live account resolver or production database writes are included.
- No API route is enabled by these modules alone.
- No production domain, DNS, old Worker, Firebase users, database or storage
  rules are changed.
- Before route activation, add and test the repository adapter, durable
  rate-limit adapter, Firebase ID-token verification and auth-version
  revocation check, CORS/CSRF policy, request validation and audit events.
- Add integration tests using synthetic accounts and a test Firebase project.
  Never test by reading or mutating real customer/driver records.

## Test status
Unit test source files have been added. Execution has not yet been verified in
a configured Node/Workers test environment. Do not treat these tests as passed.
