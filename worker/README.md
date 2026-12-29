# Fresh Public Cab authentication Worker

This directory is the start of a new Worker implementation. It is intentionally separate from both deployed legacy Workers.

## Architecture constraints

- Firebase project `public-service-11054` remains the identity and application-data system of record for Authentication and Realtime Database. Firebase Storage is not activated and must not be used.
- The existing owner-authorized Supabase project is the designated private object-storage service for documents, KYC files, payment proofs, images, PDFs, and company-issued files. Preserve its existing project and bucket; do not create a replacement project.
- Cloudflare Worker is the trusted API runtime and the only path for privileged Supabase Storage operations. Firebase remains the identity source; the Worker must enforce Firebase identity, role, record ownership, and file-path authorization before every upload, download, or deletion.
- Do not introduce D1, Supabase Postgres as a second application database, Cloudflare R2, or another storage provider.
- Phone-number + password remains the user-facing login. No OTP, Gmail/email sign-in, or email verification is introduced.
- Firebase Custom Tokens are minted only on the Worker using a service-account private key held in a Cloudflare secret binding.
- Existing production Worker routes, Firebase rules, accounts, and records must remain unchanged until the replacement is tested and an explicit cutover is approved.

## Implemented in this initial source batch

`src/firebase-custom-token.js` contains a dependency-free RS256 custom-token signer for the Cloudflare Workers Web Crypto runtime. It validates UID, service-account identity, issue time, and reserved custom claims. The private key is supplied as a function argument by trusted Worker code and must originate from a Worker secret binding, never from request JSON or frontend code.

This module does not yet:
- verify phone/password credentials;
- read or migrate account records;
- assign authoritative role claims;
- implement login throttling, lockout, or recovery;
- verify Firebase ID tokens for protected API requests;
- expose any HTTP endpoint;
- configure or deploy a Worker;
- read or change production Firebase rules or data.

Those pieces must be added only after the current production account schema, UID mapping, password formats, role bindings, and deployed RTDB/Storage rules are inspected and documented. Never assume that an old Worker schema exists in the current production database.

## Required secret bindings (names only; never commit values)

The final Worker will need a fresh, owner-authorized service-account credential for `public-service-11054`, plus the project database URL and public Firebase Web API key. Secret values must be created/rotated for the fresh deployment and stored only as Cloudflare Worker secrets. Do not copy secret values from either legacy Worker. Do not send service-account JSON, private keys, recovery codes, or passwords through chat.

## Local tests

Run from this directory with Node.js 24 or later:

```sh
npm test
```

Tests use generated synthetic RSA keys only; no production credentials or Firebase project access are required.


## Newly provisioned Supabase project (2026-12-29)

- Project name: `Public Cab Private Storage`
- Project ref: `ylusaxhovoagccdoaymk`
- Region: `ap-south-1` (Mumbai)
- Project URL: `https://ylusaxhovoagccdoaymk.supabase.co`
- Initial status: `ACTIVE_HEALTHY`
- Organization: existing connected Public Cab organization; project creation quote was $0/month.
- Billing policy: keep this project on the Free plan for now. Do not add a payment method, upgrade the plan, enable paid add-ons, or incur charges. Monitor quota/usage and warn before limits are reached. Any future paid upgrade requires the owner's explicit approval.
- The project was newly created and contains no migrated application data. The `private-documents` bucket has now been created and verified: private (`public=false`), 10 MiB maximum per object, and PDF/JPEG/PNG/WebP MIME types only.
- A publishable browser key is not an authorization credential for private objects. Do not place any service-role key in GitHub or frontend code.

## Storage integration requirements

Firebase Storage is not activated in the current Spark/free project and must remain unused. The owner previously selected and provided access to an existing Supabase Storage project. Prior project notes identify a private bucket named `private-documents`, with public access disabled, a 10 MB per-file limit, and PDF/JPEG/PNG/WebP MIME restrictions; verify the currently connected project and bucket before relying on these settings.

All private file operations must be mediated by the trusted Worker using a server-only Supabase service-role secret. Never expose that secret, a Supabase service-role key, or unrestricted storage URLs to browser code. Authorize every operation against the Firebase-authenticated UID, role, assigned record, and expected object path. Use short-lived signed downloads or Worker streaming; do not make private buckets public. Keep metadata and ownership references in the Firebase application data model unless a separately approved requirement exists. Do not create a new Supabase project or bucket without explicit approval.
