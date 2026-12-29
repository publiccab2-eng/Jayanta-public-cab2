# Company Owner Password Recovery Contract

Date: 2026-12-29  
Branch: `fresh-firebase-auth-worker`

## Status

This is a fail-closed implementation contract, not an enabled recovery flow. The current Company Owner login is not backed by a Firebase Auth session, and the source evidence does not establish a server-owned owner account, Firebase UID mapping, verified recovery factor, or recovery-code verifier. Do not add a UI that claims recovery is available until the server-side flow and its proof source are configured and tested.

## Non-negotiable requirements

- Keep the visible Company Owner sign-in as phone number + password. Do not add email sign-in, email verification, or phone OTP.
- Keep recovery separate from normal login. A phone number alone, a matching legacy record, browser storage, a client-supplied role, or knowledge of profile data is not proof of ownership.
- Do not embed a recovery code, owner password, verifier, signing key, or other secret in `admin-index.html`, any other frontend file, a public RTDB node, or a client-readable API response.
- Do not invent a default/master recovery code, infer an owner UID, or automatically create an owner account.
- Do not reset or overwrite a legacy password until the owner identity and the recovery proof have been reconciled and verified server-side.
- Recovery must be rate-limited by account and source, use short-lived one-time challenges, bind the challenge to the owner identity and recovery purpose, and consume it atomically on successful reset. Expired, replayed, malformed, or ambiguous challenges must fail closed.
- Password reset must update the trusted credential store only after proof verification, invalidate outstanding recovery challenges, and revoke existing refresh sessions/tokens where supported. The user must then sign in again.
- Do not reveal whether a submitted phone number belongs to the Company Owner. Use a generic response and apply uniform rate limits.
- Record minimal security audit metadata (event type, timestamp, result, request correlation, and relevant non-secret identifiers). Never log passwords, recovery secrets, tokens, or proof contents.
- Keep production data, rules, deployed Workers, and current owner access unchanged until the complete implementation is tested and the user explicitly authorizes any cutover.

## Required trusted server flow

1. Accept a normalized phone number and recovery request over HTTPS.
2. Apply account/source rate limits and return a generic acknowledgement regardless of whether an owner record exists.
3. Resolve the Company Owner through a server-owned, reviewed owner identity mapping. Reject missing, duplicate, or inconsistent mappings.
4. Issue a cryptographically random, short-lived, one-time recovery challenge only through a recovery factor that has already been independently verified and securely provisioned for this owner. Store only a protected verifier and challenge metadata server-side.
5. Verify the submitted proof server-side with constant-time comparison where applicable; atomically consume the challenge to prevent replay.
6. Accept a new password only after proof succeeds. Hash it using a reviewed password-hashing scheme and parameters; never store or return plaintext.
7. Update the owner credential and revoke sessions through trusted Firebase Admin/Identity Toolkit operations; mint a Firebase custom token only after the new credential and owner mapping are valid.
8. Return a generic success response and require a fresh login. Do not expose whether a challenge or owner mapping existed.

## Blocking inputs before implementation

The following facts are not established by the current repository evidence and must not be guessed:

- Which independently controlled recovery factor the Company Owner can actually access (for example, an offline recovery code already securely provisioned, or another approved out-of-band proof). The project must not assume an email address or phone OTP.
- The authoritative Company Owner phone-to-Firebase-UID mapping and the trusted owner account record.
- Whether any existing recovery secret/verifier has already been provisioned and, if so, its format and trusted storage location.
- The approved password-hashing algorithm/parameters and session-revocation mechanism for this Firebase project.

Until these are supplied and verified, keep the recovery implementation disabled and retain the strict release-gate blocker. A decorative Forgot Password link, client-side check, or unverified reset endpoint is not an acceptable substitute.

## Verification requirements

Add tests for: unknown/ambiguous owner mapping; invalid, expired, replayed and wrong-purpose challenge; brute-force/rate-limit behavior; generic responses that do not enumerate accounts; concurrent challenge consumption; invalid proof; password-hash failure; session revocation failure; token minting only after successful reset; and absence of secrets in frontend bundles, logs, and API responses.

No production owner account, credential, recovery factor, Firebase rules, or deployed service was changed while defining this contract.
