# Read-only legacy account mapping assessment

Assessment date: 2026-12-29
Firebase project: `public-service-11054`
Source: owner-provided `public-service-11054-default-rtdb-export.json` (18,057,187 bytes).
Handling: structural metadata only. No credential values, phone numbers, names, photos, document data, payment details, or record identifiers are reproduced here.

## 1. Observed top-level account-like nodes

The export contains these candidate account nodes:

| Node | Record count | Records with phone field | Records with password field | Records with explicit UID-like field | Records with role/accountType |
|---|---:|---:|---:|---:|---:|
| customers | 9 | 9 | 0 | 0 | 0 |
| drivers | 4 | 3 | 3 | 0 | 0 |
| serviceProviders | 1 | 1 | 1 | 0 | 0 |
| partners | 1 | 1 | 1 | 0 | 1 |
| managers | 2 | 1 | 1 | 0 | 0 |
| agents | 2 | 2 | 2 | 0 | 0 |
| providers | 1 | 1 | 1 | 0 | 0 |

Counts describe only the supplied export snapshot; they are not claims about the current live database or all registered accounts.

## 2. Key and identity observations

- Customer records are keyed by digit-only phone-like keys in this snapshot.
- Driver, Service Provider and Partner records use non-phone/prefixed keys in this snapshot.
- Manager, Agent and Provider keys require separate inspection; their keys must not be assumed to be Firebase UIDs.
- None of the inspected account records contains an explicit `uid`, `authUid`, or `firebaseUid` field.
- Role metadata is not consistently present. It cannot be trusted as a complete role registry.
- The normalized phone field is not globally unique across candidate role nodes: three phone values appear in more than one role node in this snapshot. The actual values are deliberately omitted.

## 3. Security consequences

1. Do not map a Firebase UID from a phone number or a client-provided record key.
2. Do not assume one universal account node or one universal key format.
3. Do not infer a role from a phone number, record prefix, localStorage, or a client-supplied role.
4. A login lookup must evaluate only the requested role's explicitly approved legacy source and must reject zero matches, multiple matches, malformed records, suspended/inactive accounts, and cross-role ambiguity.
5. The mapping from a verified Firebase UID to a legacy record must be created and stored by a trusted server-side migration/issuer after a verified account match. The browser must never choose or create that mapping.
6. The export contains legacy password fields in several account nodes, while Customer records in this snapshot do not contain a password field. This is not enough evidence to infer the live login password contract. Do not implement password verification or mass migration from these observations alone.
7. Existing password-bearing records must be treated as sensitive legacy credentials. Never commit their values, return them to clients, log them, or use them in test fixtures.

## 4. Mapping decisions intentionally not made

The following are still unresolved and must not be guessed:

- Which of `providers`, `serviceProviders`, and any other role represents each currently active Service Provider login flow.
- Whether manager/agent accounts are active production roles and which exact panel/login source owns them.
- Whether a role has multiple login paths or duplicate legacy records outside this snapshot.
- The exact password encoding/format and any historical transformations.
- Whether an existing Firebase Auth UID already maps to any legacy record.
- The authoritative active/suspended/approved status field and allowed status values for every role.
- The complete list of role names, partner subroles and section permissions.

## 5. Safe next implementation sequence

1. Read the current login/register source for each role and map each visible login action to its exact intended legacy node; do not reuse older Worker backend logic.
2. Define a reviewed role-to-node allowlist and role-specific record-key resolver from the current source and sanitized schema.
3. Define collision behavior and a one-to-one UID mapping record. Reject ambiguous matches; never silently pick the first result.
4. Verify the precise legacy password format in a trusted, non-logging test environment. Add synthetic fixtures only; do not copy real credentials.
5. Implement a server-only credential verifier and account resolver after the above contracts are confirmed.
6. Add synthetic tests for role mismatch, duplicate phone across roles, missing/inactive records, malformed records, and UID mapping collisions.
7. Keep production RTDB rules and existing login paths unchanged until full compatibility tests and explicit cutover approval.

## 6. Current result

This is a read-only schema assessment only. No production Firebase records, rules, users, passwords, Storage objects, deployed Workers, app URLs, or frontend files were changed. No account mapping or login migration is claimed complete.
