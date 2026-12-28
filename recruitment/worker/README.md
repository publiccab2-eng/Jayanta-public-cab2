# Public Cab Recruitment Worker — isolated foundation

This is a separate Worker source package. It does not replace or modify the existing Public Cab API Worker and is not deployed by this commit.

## Bindings and secrets
- D1 binding: RECRUITMENT_DB points only to public-cab-api-v2-recruitment.
- Secret: RECRUITMENT_DOCUMENT_ENCRYPTION_KEY must be a newly generated random 32-byte AES-256 key encoded as 64 hex characters or base64url. Never commit it or put it in vars.
- FIREBASE_PROJECT_ID is public-service-11054.
- COMPANY_ROLE_CLAIM defaults to role. Firebase ID tokens must contain a trusted custom role claim: admin, customer, driver, or service_provider. Verify the exact claim from the existing authentication backend before connecting the UI.
- ALLOWED_ORIGINS must contain exact trusted HTTPS origins; never use wildcard CORS.

## Storage and privacy
Documents are encrypted server-side with AES-256-GCM before storage in D1 chunks. Each chunk uses a fresh 96-bit IV. Uploads also verify PDF/JPEG/PNG file signatures against the declared MIME type. The raw key is never returned. Downloads are restricted to the owning applicant account or company role. Company deletion removes encrypted chunks but retains metadata, SHA-256 digest, and audit history. Maximum file size is 1.5 MiB; accepted MIME types are PDF, JPEG, PNG.

## API
- GET /health
- POST, GET /v1/applications
- GET /v1/applications/:id
- GET /v1/applications/:id/status-events
- PATCH /v1/company/applications/:id/status
- POST /v1/company/applications/:id/interviews
- PATCH /v1/company/interviews/:id/result
- GET /v1/applications/:id/interviews
- POST /v1/applications/:id/documents
- GET /v1/documents/:id
- DELETE /v1/company/documents/:id

## Integration gates
1. Verify the exact trusted custom role claim emitted by the current Public Cab authentication backend.
2. Add the D1 binding and encryption secret only to this new Worker, never the existing API Worker.
3. Set exact Public Cab HTTPS origins and attach a route only after review and explicit deployment authorization.
4. Run endpoint-level authorization tests in an isolated staging instance before production cutover.
