# Firebase UID Mapping Provisioning — Safe Design Contract

Status: design only; no production mapping writes or account migration are authorized.

## Purpose

The read-only adapter in `worker/src/firebase-rtdb-uid-mapping-reader.js` resolves a legacy account only when a server-owned Firebase UID mapping already exists. This document defines the minimum checks a future provisioning implementation must satisfy before any mapping can be written.

## Proposed mapping record

The current read-only adapter expects this canonical location:

`authUidMappings/{role}/{legacyNode}/{hex(UTF8(legacyKey))}`

The record must contain exactly the identity fields needed for verification:

- `role`
- `legacyNode`
- `legacyKey`
- `phone`
- `uid`

The path is a proposed schema in this branch, not a claim that this node exists in the live database.

## Required provisioning checks

A trusted provisioning operation must:

1. Run only in a server-controlled migration/provisioning environment. Never accept writes from a browser, panel, client-supplied role, localStorage value, or unverified request.
2. Verify the legacy account from its authoritative role-specific source, including exact node/key/phone identity.
3. Verify that the target Firebase Auth UID already exists in the intended Firebase project `public-service-11054`.
4. Verify the account-to-UID relationship using an independently reviewed, authoritative identity proof. A phone number or RTDB key alone is not proof of UID ownership.
5. Reject a legacy identity that already maps to a different UID.
6. Reject a UID already assigned to another legacy identity or role. A reverse UID index is required for this check.
7. Make the forward and reverse index update race-safe. A sequence of independent read-then-write operations is insufficient. Use a transaction/serialized provisioning mechanism with a documented concurrency guarantee; do not assume multi-location update alone provides uniqueness.
8. Be idempotent: repeating the same exact verified mapping must not create another mapping or change identity.
9. Record a minimal audit event without password, access token, private key, KYC document, or other secret material.
10. Fail closed on missing, duplicate, malformed, conflicting, or unreadable records.

## Required reverse index

Before provisioning can be implemented, the team must approve a reverse index design that maps each Firebase UID to exactly one tuple:

`{ role, legacyNode, legacyKey }`

The forward and reverse records must agree. The reverse index must not reveal phone numbers or profile data to clients.

## Role and account eligibility

The existing source audit has not established a complete, authoritative eligibility policy for every role. Do not provision mappings for Pending, Suspended, Blocked, Deactivated, ambiguous, or otherwise unverified accounts. Do not infer eligibility from client-side status checks.

Customer first-use enrolment and Company Owner identity/recovery remain separate unresolved contracts. Do not auto-provision either based only on phone/name knowledge or embedded frontend credentials.

## Explicitly prohibited

- No UID derived from phone number, RTDB key, role, or record contents.
- No migration of plaintext-looking legacy password fields.
- No automatic account creation or UID assignment.
- No production RTDB writes, rules changes, Auth user creation/deletion, password reset, or destructive cutover as part of this design.
- No weakening of deny-by-default database or storage rules.

## Exit criteria before implementation

- Reviewed role-specific source-of-truth and eligibility policy for each role.
- Approved forward and reverse mapping schema.
- Approved identity-proof procedure for binding a legacy account to a Firebase Auth UID.
- Race-safe uniqueness strategy and idempotency tests.
- Audit and rollback plan.
- Synthetic tests for conflicts, duplicate UIDs, duplicate legacy identities, concurrent provisioning, partial failures, and retry behavior.

Until all exit criteria are met, the production mapping store must remain untouched.
