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
- `POST /v1/applications/:id/interviews` — company-only interview scheduling.
- `POST /v1/applications/:id/documents` — multipart upload; applicants can upload their own proofs, company can upload company letters.
- `GET /v1/applications/:id/documents/:documentId` — owner/company authorized download with AES-GCM and SHA-256 integrity verification.
- `DELETE /v1/applications/:id/documents/:documentId` — company-only deletion; encrypted chunks are removed and the document tombstone/audit record remains.

## Security notes and known integration gates

- No key or credential is included in source.
- Documents are encrypted in 96 KiB AES-GCM chunks in D1; each chunk gets a fresh 96-bit IV. The key must be exactly 32 random bytes.
- Maximum document size is 1.5 MiB, matching the existing database constraints.
- All routes except health require a verified Firebase ID token. The implementation requires a signed `role` custom claim; do not deploy until the current Public Cab custom-token issuer is confirmed to mint the exact claim. If it does not, integrate the authoritative role lookup before deployment; never trust a client-supplied role.
- CORS is deny-by-default unless exact origins are configured.
- The existing database schema was observed to include the six Recruitment tables. The migration uses `IF NOT EXISTS` so it can also provision an empty test database.
- This first source batch is not a production-ready release: add integration tests against the actual auth issuer and run the security suite before deployment.
