/**
 * Server-side credential verification boundary.
 *
 * This module deliberately does not interpret legacy password fields or choose
 * a hash format. A trusted role-specific adapter must return only a modern
 * encoded password hash, and a reviewed verifier must validate that encoding.
 * Never pass a browser record or plaintext legacy password into this module.
 */
const GENERIC_FAILURE = "The supplied credentials are not valid.";

export function createCredentialVerifier({ readPasswordHash, verifyPasswordHash }) {
  if (typeof readPasswordHash !== "function" || typeof verifyPasswordHash !== "function") {
    throw new TypeError("Trusted hash lookup and password-hash verification functions are required.");
  }

  return async function verifyAccountPassword({ account, password }) {
    if (!account || typeof account !== "object" || Array.isArray(account) ||
        typeof password !== "string" || password.length < 1 || password.length > 1024) {
      return Object.freeze({ authenticated: false, reason: GENERIC_FAILURE });
    }

    let encodedHash;
    try {
      encodedHash = await readPasswordHash(account);
    } catch {
      return Object.freeze({ authenticated: false, reason: GENERIC_FAILURE });
    }

    // Missing, plaintext-looking, malformed, or unsupported encodings fail
    // closed. The selected hash adapter owns the exact accepted format.
    if (typeof encodedHash !== "string" || encodedHash.length < 20 || encodedHash.length > 2048) {
      return Object.freeze({ authenticated: false, reason: GENERIC_FAILURE });
    }

    let matches = false;
    try {
      matches = await verifyPasswordHash({ password, encodedHash });
    } catch {
      return Object.freeze({ authenticated: false, reason: GENERIC_FAILURE });
    }

    if (matches !== true) return Object.freeze({ authenticated: false, reason: GENERIC_FAILURE });
    return Object.freeze({ authenticated: true });
  };
}
