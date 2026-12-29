/**
 * One-time recovery challenge verification boundary.
 *
 * This module is intentionally not a recovery endpoint and does not issue or
 * deliver recovery proofs. A separately reviewed owner-identity resolver and
 * independently provisioned recovery-factor adapter are prerequisites.
 *
 * The challenge store must be server-only. consumeChallenge must implement an
 * atomic compare-and-swap on id + version + unconsumed state so concurrent
 * requests cannot both consume the same challenge.
 */
const GENERIC_FAILURE = "The recovery request could not be verified.";
const PURPOSE = "company-owner-password-reset";

function fail() {
  return Object.freeze({ verified: false, reason: GENERIC_FAILURE });
}

function validText(value, max = 256) {
  return typeof value === "string" && value.length > 0 && value.length <= max &&
    !/[\u0000-\u001f\u007f]/.test(value);
}

export function createRecoveryChallengeVerifier({
  readChallenge,
  verifyProof,
  consumeChallenge,
  now = () => Date.now()
}) {
  if (typeof readChallenge !== "function" ||
      typeof verifyProof !== "function" ||
      typeof consumeChallenge !== "function" ||
      typeof now !== "function") {
    throw new TypeError("Trusted challenge lookup, proof verification, atomic consumption and clock are required.");
  }

  return async function verifyAndConsume({ challengeId, ownerUid, proof }) {
    if (!validText(challengeId, 128) || !validText(ownerUid, 128) ||
        !validText(proof, 2048)) return fail();

    let challenge;
    try {
      challenge = await readChallenge(challengeId);
    } catch {
      return fail();
    }

    if (!challenge || typeof challenge !== "object" || Array.isArray(challenge) ||
        challenge.id !== challengeId || challenge.ownerUid !== ownerUid ||
        challenge.purpose !== PURPOSE || !validText(challenge.proofVerifier, 2048) ||
        !Number.isSafeInteger(challenge.expiresAt) || !Number.isSafeInteger(challenge.version) ||
        challenge.version < 1 || challenge.consumedAt != null) return fail();

    let currentTime;
    try {
      currentTime = now();
    } catch {
      return fail();
    }
    if (!Number.isSafeInteger(currentTime) || currentTime < 0 || challenge.expiresAt <= currentTime) {
      return fail();
    }

    let matches = false;
    try {
      matches = await verifyProof({ proof, proofVerifier: challenge.proofVerifier });
    } catch {
      return fail();
    }
    if (matches !== true) return fail();

    let consumed = false;
    try {
      consumed = await consumeChallenge({
        challengeId,
        ownerUid,
        purpose: PURPOSE,
        expectedVersion: challenge.version,
        consumedAt: currentTime
      });
    } catch {
      return fail();
    }
    if (consumed !== true) return fail();

    return Object.freeze({ verified: true, ownerUid, purpose: PURPOSE });
  };
}

export const COMPANY_OWNER_RECOVERY_PURPOSE = PURPOSE;
