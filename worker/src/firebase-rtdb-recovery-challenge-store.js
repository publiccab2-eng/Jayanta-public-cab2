const PURPOSE = "company-owner-password-reset";

function validId(value) {
  return typeof value === "string" && value.length > 0 && value.length <= 128 &&
    !/[\\u0000-\\u001f\\u007f/]/.test(value);
}

function validRecord(record, id) {
  return !!record && typeof record === "object" && !Array.isArray(record) &&
    record.id === id && typeof record.ownerUid === "string" &&
    record.purpose === PURPOSE && typeof record.proofVerifier === "string" &&
    Number.isSafeInteger(record.expiresAt) && Number.isSafeInteger(record.version) &&
    record.version > 0;
}

/**
 * Server-only Firebase RTDB adapter for one-time recovery challenges.
 *
 * readRecord(path) must perform a privileged RTDB read.
 * transactionRecord(path, updater) must execute updater atomically using an
 * RTDB transaction and return { committed: boolean, snapshot: value }.
 * Neither adapter may be exposed to browser callers. This module does not
 * issue challenges, deliver recovery proofs, or change owner credentials.
 */
export function createFirebaseRtdbRecoveryChallengeStore({ readRecord, transactionRecord }) {
  if (typeof readRecord !== "function" || typeof transactionRecord !== "function") {
    throw new TypeError("Trusted RTDB read and atomic transaction adapters are required.");
  }

  function pathFor(id) {
    if (!validId(id)) throw new TypeError("Invalid recovery challenge id.");
    return `recoveryChallenges/${id}`;
  }

  async function readChallenge(id) {
    const record = await readRecord(pathFor(id));
    if (record == null) return null;
    if (!validRecord(record, id)) throw new TypeError("Malformed recovery challenge record.");
    return Object.freeze({
      id: record.id,
      ownerUid: record.ownerUid,
      purpose: record.purpose,
      proofVerifier: record.proofVerifier,
      expiresAt: record.expiresAt,
      version: record.version,
      consumedAt: record.consumedAt == null ? null : record.consumedAt
    });
  }

  async function consumeChallenge({ challengeId, ownerUid, purpose, expectedVersion, consumedAt }) {
    if (!validId(challengeId) || typeof ownerUid !== "string" || ownerUid.length === 0 ||
        purpose !== PURPOSE || !Number.isSafeInteger(expectedVersion) ||
        expectedVersion < 1 || !Number.isSafeInteger(consumedAt) || consumedAt < 0) {
      return false;
    }

    const result = await transactionRecord(pathFor(challengeId), current => {
      if (!validRecord(current, challengeId) || current.ownerUid !== ownerUid ||
          current.purpose !== purpose || current.version !== expectedVersion ||
          current.consumedAt != null || current.expiresAt <= consumedAt) {
        return; // Abort the transaction; never overwrite a changed challenge.
      }
      return { ...current, consumedAt, version: current.version + 1 };
    });

    return !!result && result.committed === true &&
      validRecord(result.snapshot, challengeId) &&
      result.snapshot.ownerUid === ownerUid &&
      result.snapshot.purpose === purpose &&
      result.snapshot.consumedAt === consumedAt &&
      result.snapshot.version === expectedVersion + 1;
  }

  return Object.freeze({ readChallenge, consumeChallenge });
}
