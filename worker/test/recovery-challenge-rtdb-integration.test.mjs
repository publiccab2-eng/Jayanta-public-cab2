import test from "node:test";
import assert from "node:assert/strict";
import { createRecoveryChallengeVerifier, COMPANY_OWNER_RECOVERY_PURPOSE } from "../src/recovery-challenge.js";
import { createFirebaseRtdbRecoveryChallengeStore } from "../src/firebase-rtdb-recovery-challenge-store.js";

test("composes the verifier with the RTDB store and permits only one concurrent consumption", async () => {
  let record = {
    id: "integration-challenge-1",
    ownerUid: "company-owner-uid",
    purpose: COMPANY_OWNER_RECOVERY_PURPOSE,
    proofVerifier: "synthetic-verifier",
    expiresAt: 9000,
    version: 1,
    consumedAt: null
  };
  let transactionTail = Promise.resolve();

  const store = createFirebaseRtdbRecoveryChallengeStore({
    readRecord: async path => {
      assert.equal(path, "recoveryChallenges/integration-challenge-1");
      return record ? { ...record } : null;
    },
    transactionRecord: async (path, updater) => {
      assert.equal(path, "recoveryChallenges/integration-challenge-1");
      let release;
      const previous = transactionTail;
      transactionTail = new Promise(resolve => { release = resolve; });
      await previous;
      try {
        const next = updater(record ? { ...record } : null);
        if (next === undefined) return { committed: false, snapshot: record };
        record = next;
        return { committed: true, snapshot: { ...record } };
      } finally {
        release();
      }
    }
  });

  const verifyAndConsume = createRecoveryChallengeVerifier({
    readChallenge: store.readChallenge,
    verifyProof: async ({ proof, proofVerifier }) =>
      proof === "synthetic-valid-proof" && proofVerifier === "synthetic-verifier",
    consumeChallenge: store.consumeChallenge,
    now: () => 1000
  });

  const results = await Promise.all([
    verifyAndConsume({
      challengeId: "integration-challenge-1",
      ownerUid: "company-owner-uid",
      proof: "synthetic-valid-proof"
    }),
    verifyAndConsume({
      challengeId: "integration-challenge-1",
      ownerUid: "company-owner-uid",
      proof: "synthetic-valid-proof"
    })
  ]);

  assert.equal(results.filter(result => result.verified === true).length, 1);
  assert.equal(results.filter(result => result.verified === false).length, 1);
  assert.equal(record.consumedAt, 1000);
  assert.equal(record.version, 2);
});

test("the composed flow fails closed for wrong owner and wrong proof", async () => {
  const record = {
    id: "integration-challenge-2",
    ownerUid: "company-owner-uid",
    purpose: COMPANY_OWNER_RECOVERY_PURPOSE,
    proofVerifier: "synthetic-verifier",
    expiresAt: 9000,
    version: 1,
    consumedAt: null
  };
  const store = createFirebaseRtdbRecoveryChallengeStore({
    readRecord: async () => record,
    transactionRecord: async (_path, updater) => {
      const next = updater(record);
      return next
        ? { committed: true, snapshot: next }
        : { committed: false, snapshot: record };
    }
  });
  const verifyAndConsume = createRecoveryChallengeVerifier({
    readChallenge: store.readChallenge,
    verifyProof: async ({ proof }) => proof === "synthetic-valid-proof",
    consumeChallenge: store.consumeChallenge,
    now: () => 1000
  });

  const wrongOwner = await verifyAndConsume({
    challengeId: "integration-challenge-2",
    ownerUid: "different-owner",
    proof: "synthetic-valid-proof"
  });
  assert.equal(wrongOwner.verified, false);

  const wrongProof = await verifyAndConsume({
    challengeId: "integration-challenge-2",
    ownerUid: "company-owner-uid",
    proof: "incorrect-proof"
  });
  assert.equal(wrongProof.verified, false);
});
