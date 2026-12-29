# Firebase Emulator deny-by-default rules tests

These tests exercise the current local quarantine rules in isolated Firebase emulators using the demo project ID `demo-publiccab-security-rules`. They do not connect to, read from, or deploy to the production project.

## Assertions

For both unauthenticated and authenticated synthetic clients:
- RTDB read is denied.
- RTDB write is denied.
- Storage read is denied.
- Storage write is denied.

This verifies the current deny-all baseline only. It does not prove that a future role-scoped ruleset is correct, nor does it validate custom-token issuance, real account ownership, or application workflows.

Run in CI with Firebase Database and Storage emulators. Java is required by the emulator runtime.

Do not deploy this baseline to production while existing application services need client-side Firebase access. A later production policy must be derived from verified UID-to-account mapping and actual role-specific paths, then tested for both allowed and denied operations before any explicit cutover.
