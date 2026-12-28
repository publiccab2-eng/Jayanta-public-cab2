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
- The dedicated Recruitment D1 database `public-cab-api-v2-recruitment` was verified empty before setup. The six Recruitment tables and indexes now exist. Reproducible schema SQL is committed in `migrations/0001_recruitment_schema.sql`; `migrations/0002_status_event_actor_roles.sql` corrects the status-event role constraint. The 0002 correction was applied directly to the empty D1 database and its resulting table definition was verified. The database does not currently contain a Wrangler migration ledger, so migration-ledger adoption must be reconciled before running `wrangler d1 migrations apply`. No applicant, employee, or legacy records were imported.
- Application lifecycle transitions are enforced server-side; initial pending status, interview scheduling, interview completion and company status changes are recorded in the status history.
- Document metadata and encrypted chunks are inserted in one D1 batch, and download verifies SHA-256 after AES-GCM decryption.
- CI tests cover unauthenticated rejection, CORS allowlisting, lifecycle transitions, ownership, document categories, file signatures, request size limits, and Firebase identity/session claim consistency. These do not replace end-to-end tests against the real Firebase issuer.
- Authentication integration remains blocked: the current `index.html` and `admin-index.html` sources do not expose Firebase `signInWithCustomToken` or a verified server-side custom-token issuer. The Recruitment Worker now requires a cryptographically verified Firebase ID token with matching `sub`/`user_id`, valid session timestamps, and a signed `role` custom claim. Do not trust localStorage role values or client-supplied roles. A secure server-side phone/password-to-Firebase-custom-token issuer (using fresh credential storage and authoritative role assignment) must be implemented and verified before this Worker can accept real sessions.
- The Worker script has not been created/deployed, and no production Worker was changed. Configure a newly generated encryption secret and exact HTTPS CORS origins only when the isolated Worker is provisioned. Run end-to-end auth, ownership, upload/download, deletion, and cross-account security tests before deployment.
