# Public Cab Recruitment Worker

An isolated, non-deployed Worker implementation for Recruitment. It is intentionally kept on a feature branch and does not alter the existing production Worker.

## Required configuration

- D1 binding: `RECRUITMENT_DB` (the dedicated Recruitment D1 database).
- Worker secret: `RECRUITMENT_DOCUMENT_ENCRYPTION_KEY`, generated as 32 cryptographically random bytes and base64-encoded. Never commit it.
- `FIREBASE_PROJECT_ID=public-service-11054`.
- `CORS_ALLOWED_ORIGINS`: exact HTTPS origins for the approved Public Cab panels; do not use a wildcard.
- Firebase ID tokens must contain a verified custom claim `role` with one of `admin`, `customer`, `driver`, `service_provider`. The token subject is the account UID. This is a fail-closed contract and must be checked against the current authentication issuer before integration.

## API

- `GET /health` — non-sensitive configuration readiness only.
- `POST /v1/applications` — authenticated applicant submits; status starts at pending.
- `GET /v1/applications` — company sees all; applicant sees only own.
- `GET /v1/applications/:id` — owner/company status, interviews and document metadata.
- `PATCH /v1/applications/:id/status` — company-only lifecycle update with optimistic version check.
- `POST /v1/applications/:id/interviews` — company-only interview scheduling after document review.
- `PATCH /v1/applications/:id/interviews/:interviewId` — company-only interview result update; records lifecycle changes.
- `POST /v1/applications/:id/documents` — multipart upload; applicants can upload their own proofs, company can upload company letters.
- `GET /v1/applications/:id/documents/:documentId` — owner/company authorized download with AES-GCM and SHA-256 integrity verification.
- `DELETE /v1/applications/:id/documents/:documentId` — company-only deletion; encrypted chunks are removed and the document tombstone/audit record remains.

## Security notes and known integration gates

- No key or credential is included in source.
- Documents are encrypted in 96 KiB AES-GCM chunks in D1; each chunk gets a fresh 96-bit IV. The key must be exactly 32 random bytes.
- Maximum document size is 1.5 MiB, matching the existing database constraints.
- All routes except health require a verified Firebase ID token. The implementation requires a signed `role` custom claim; do not deploy until the current Public Cab custom-token issuer is confirmed to mint the exact claim. If it does not, integrate the authoritative role lookup before deployment; never trust a client-supplied role.
- CORS is deny-by-default unless exact origins are configured.
- The checked Cloudflare Recruitment D1 database currently has zero tables. The migration file defines the six isolated Recruitment tables; it has not been applied to the live database. Apply it only after the auth and encryption configuration gates are resolved.
- Application lifecycle transitions are enforced server-side; initial pending status, interview scheduling, interview completion and company status changes are recorded in the status history.
- Document metadata and encrypted chunks are inserted in one D1 batch, and download verifies SHA-256 after AES-GCM decryption.
- CI tests cover unauthenticated rejection, CORS allowlisting, lifecycle transitions and chunk limits. These do not replace end-to-end tests against the real Firebase issuer.
- This source batch is not a production-ready release: verify the actual auth issuer, configure a fresh encryption secret and exact CORS origins, apply the migration to the empty dedicated database, and run integration/security tests before deployment.
