# Public Cab API v2 authentication — integration gate

## Implemented modules
- Phone normalization and PBKDF2-SHA256 password verification.
- Firebase custom-token signing and Identity Toolkit exchange.
- Firebase ID-token signature/JWK and claim verification.
- Phone/password login service with hashed phone/IP rate-limit keys.
- Session authorization with live account status and auth-version checks.
- Isolated D1 account repository and durable D1 login limiter.
- Worker entry point with login and session routes.

## HTTP routes
- `GET /v2/health`: minimal liveness response only.
- `POST /v2/auth/login`: accepts phone, password and role; returns a Firebase session.
- `GET /v2/auth/session`: verifies a Firebase ID token and rechecks the account role/status/authVersion in D1.

The Worker rejects unknown browser origins; browser CORS is limited to
`https://publiccab.online`. Requests without an Origin header are allowed
for native clients, but still require valid authentication for protected
operations. Login request bodies are capped at 8 KiB and responses are
non-cacheable. Only the two authentication routes are enabled; no business
or customer/driver data endpoints are exposed.

## Worker configuration
`wrangler.toml` targets only the isolated `public-cab-api-v2` Worker and
the dedicated `public-cab-api-v2-auth` D1 database. It does not define a
production custom domain or route. The Worker remains non-public on
workers.dev until a later controlled integration step.

Required secret bindings:
- `FIREBASE_SERVICE_ACCOUNT_JSON`
- `FIREBASE_WEB_API_KEY`

Required D1 binding:
- `AUTH_DB`

Never log or return secret values. Never put secrets in frontend code.

## Test status
Run `npm test` from this directory. Unit tests and route-level HTTP tests
cover cryptographic helpers, credential failure paths, request validation,
origin handling, response minimization and session-token rejection. Passing
unit tests do not establish live Firebase or end-to-end production readiness.

## Safety boundary
This isolated authentication store is empty and is not connected to legacy
customer, driver or company data. Do not import live accounts or attach the
production domain until a separately reviewed synthetic integration and
security test has passed. Do not modify or delete the existing production
Worker, DNS, Firebase users, databases, Storage rules or user records.
