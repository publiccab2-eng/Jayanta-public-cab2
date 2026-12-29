# Firebase deny-by-default rules baseline

Status: local source baseline only — NOT deployed.
Project target: `public-service-11054`.

## Rules in this baseline

- Realtime Database root reads and writes are denied.
- Cloud Storage reads and writes are denied for every object path.
- No role, owner, UID, path, or record schema is guessed.
- No browser/client is granted access based on a supplied role or ID.

## Critical operational warning

These rules intentionally make the configured RTDB and Storage inaccessible to clients if deployed as-is. They are a secure quarantine baseline, not a production-ready role policy. Do not deploy them to the live project while existing services are expected to operate. They must first be tested in an isolated Firebase Emulator/staging environment, then replaced with narrowly scoped role/ownership rules based on verified data paths and actual application API operations.

The presence of these files does not mean production Firebase rules have been changed or that production data is protected by this local baseline. Production rules, accounts, and records remain untouched.

## Next gate

Before any live deployment: export and back up deployed rules, verify Auth UID mappings, define and test each role's exact read/write paths, test both allowed and denied operations in the Emulator, validate all business workflows, and obtain explicit cutover approval.
