# Public Cab authentication migration — next-stage findings

Date: 2026-12-29
Branch: fresh-firebase-auth-worker
Reviewed commit: 3b5fcf05a85578a0eb291fc109257235691d1511

## Verified CI state

- Firebase Realtime Database deny-by-default emulator tests: PASS (unauthenticated and authenticated read/write attempts denied).
- Firebase Storage deny-by-default emulator tests: PASS (unauthenticated and authenticated read/write attempts denied).
- Fresh Worker authentication unit tests: PASS.
- Static security release gate: FAIL, 15 blockers.

## Static gate blockers

The strict audit reports the following categories:

1. For each of index.html, admin-index.html and driver-panel.html:
   - Firebase Auth SDK not loaded.
   - Firebase custom-token sign-in not integrated.
   - Client-side plaintext password comparison check is not yet satisfied.
   - Legacy localStorage identity marker check is not yet satisfied.
2. Frontend credential exposure scan:
   - index.html: PASS.
   - admin-index.html: BLOCK — embedded company credential constant detected.
   - driver-panel.html: BLOCK — embedded company credential constant detected.
3. Company Recovery Code / Forgot Password flow: BLOCK — no matching flow detected in admin-index.html.

The scan intentionally does not print or copy any detected credential values into this report.

## Safe implementation boundary

Do not merely delete the embedded credential constants or insert Firebase SDK markers to silence the scanner. First map the current login forms and their success/failure/session handling, then replace credential checks with a Worker endpoint that:
- accepts only the role, normalized phone number and password over HTTPS;
- reads the relevant account record only on the trusted server side;
- verifies the actual stored password hash using its confirmed format and a suitable password-hashing implementation;
- fails closed for ambiguous duplicate phone matches, unknown role mappings, disabled/unapproved accounts and malformed records;
- issues a Firebase custom token only after successful verification;
- never returns stored password/hash or private account fields;
- establishes role/ownership authorization on every backend request rather than trusting localStorage or hidden UI.

Do not infer legacy node-to-role mappings or password formats from phone-number overlap. Confirm the real company recovery-code issuance, storage, expiry, attempt limits and reset policy before implementing the recovery flow.

## Production safety

No Firebase production rules, live database records, credentials, Storage objects, Worker deployment or hosting configuration were changed by this audit. The deny-all rules remain a source/emulator baseline only and must not be deployed as the production rules while existing services depend on Firebase access.

## Next implementation order

1. Inventory each panel's existing login form, credential lookup, session state, logout and protected entry points without printing secret values.
2. Establish and test explicit role-to-record-source mappings and password-hash compatibility from verified source evidence.
3. Implement the Worker login endpoint and Firebase custom-token exchange with fail-closed behavior.
4. Integrate one panel at a time, remove embedded frontend credentials through a functional backend replacement, and test role isolation.
5. Specify and implement the Company Recovery Code flow.
6. Re-run strict static audit and emulator tests; only then plan a separately authorized production migration.
