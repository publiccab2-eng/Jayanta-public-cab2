import test from "node:test";
import assert from "node:assert/strict";
import { createFirebaseRtdbRecoveryChallengeStore } from "../src/firebase-rtdb-recovery-challenge-store.js";

const row = Object.freeze({
  id: "challenge-1",
  ownerUid: "owner-uid-1",
  purpose: "company-owner-password-reset",
  proofVerifier: "synthetic-verifier",
  expiresAt: 5000,
  version: 4,
  consumedAt: null
});

test("reads only the canonical challenge path and returns a minimal record", async () => {
  let path;
  const store = createFirebaseRtdbRecoveryChallengeStore({
    readRecord: async value => { path = value; return { ...row, privateExtra: "must-not-escape" }; },
    transactionRecord: async () => ({ committed: false })
  });
  assert.deepEqual(await store.readChallenge("challenge-1"), row);
  assert.equal(path, "recoveryChallenges/challenge-1");
});

test("returns null for a missing challenge and rejects malformed ids or records", async () => {
  const missing = createFirebaseRtdbRecoveryChallengeStore({
    readRecord: async () => null,
    transactionRecord: async () => ({ committed: false })
  });
  assert.equal(await missing.readChallenge("challenge-1"), null);
  await assert.rejects(missing.readChallenge("../owner"), TypeError);

  const malformed = createFirebaseRtdbRecoveryChallengeStore({
    readRecord: async () => ({ ...row, purpose: "login" }),
    transactionRecord: async () => ({ committed: false })
  });
  await assert.rejects(malformed.readChallenge("challenge-1"), TypeError);
});

test("consumes with an atomic version-checked transaction", async () => {
  let path;
  let update;
  const store = createFirebaseRtdbRecoveryChallengeStore({
    readRecord: async () => row,
    transactionRecord: async (value, updater) => {
      path = value;
      update = updater;
      const next = updater(row);
      return { committed: true, snapshot: next };
    }
  });
  assert.equal(await store.consumeChallenge({
    challengeId: "challenge-1", ownerUid: "owner-uid-1",
    purpose: "company-owner-password-reset", expectedVersion: 4, consumedAt: 1000
  }), true);
  assert.equal(path, "recoveryChallenges/challenge-1");
  assert.deepEqual(update(row), { ...row, consumedAt: 1000, version: 5 });
});

test("aborts stale, replayed, wrong-owner, wrong-purpose and expired transactions", async () => {
  for (const current of [
    { ...row, version: 5 },
    { ...row, consumedAt: 900 },
    { ...row, ownerUid: "other-owner" },
    { ...row, purpose: "login" },
    { ...row, expiresAt: 1000 }
  ]) {
    let committed = false;
    const store = createFirebaseRtdbRecoveryChallengeStore({
      readRecord: async () => current,
      transactionRecord: async (_path, updater) => {
        const next = updater(current);
        committed = next !== undefined;
        return { committed, snapshot: next ?? current };
      }
    });
    assert.equal(await store.consumeChallenge({
      challengeId: "challenge-1", ownerUid: "owner-uid-1",
      purpose: "company-owner-password-reset", expectedVersion: 4, consumedAt: 1000
    }), false);
    assert.equal(committed, false);
  }
});

test("fails closed on uncommitted transaction and requires trusted adapters", async () => {
  const store = createFirebaseRtdbRecoveryChallengeStore({
    readRecord: async () => row,
    transactionRecord: async () => ({ committed: false, snapshot: row })
  });
  assert.equal(await store.consumeChallenge({
    challengeId: "challenge-1", ownerUid: "owner-uid-1",
    purpose: "company-owner-password-reset", expectedVersion: 4, consumedAt: 1000
  }), false);
  assert.throws(() => createFirebaseRtdbRecoveryChallengeStore({}), /required/);
});
