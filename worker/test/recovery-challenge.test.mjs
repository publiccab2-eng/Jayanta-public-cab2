import test from "node:test";
import assert from "node:assert/strict";
import { createRecoveryChallengeVerifier, COMPANY_OWNER_RECOVERY_PURPOSE } from "../src/recovery-challenge.js";

const base = {
  id: "challenge-1",
  ownerUid: "owner-uid-1",
  purpose: COMPANY_OWNER_RECOVERY_PURPOSE,
  proofVerifier: "synthetic-proof-verifier",
  expiresAt: 5000,
  version: 3,
  consumedAt: null
};

function setup({ challenge = base, proofMatches = true, consumeResult = true,
  readError = false, verifyError = false, consumeError = false, time = 1000 } = {}) {
  const calls = { reads: [], proofs: [], consumes: [] };
  const verify = createRecoveryChallengeVerifier({
    readChallenge: async id => {
      calls.reads.push(id);
      if (readError) throw new Error("private read error");
      return challenge;
    },
    verifyProof: async input => {
      calls.proofs.push(input);
      if (verifyError) throw new Error("private verifier error");
      return proofMatches;
    },
    consumeChallenge: async input => {
      calls.consumes.push(input);
      if (consumeError) throw new Error("private consume error");
      return consumeResult;
    },
    now: () => time
  });
  return { verify, calls };
}

test("accepts a valid proof only after atomic challenge consumption", async () => {
  const { verify, calls } = setup();
  const result = await verify({ challengeId: "challenge-1", ownerUid: "owner-uid-1", proof: "synthetic-proof" });
  assert.deepEqual(result, { verified: true, ownerUid: "owner-uid-1", purpose: COMPANY_OWNER_RECOVERY_PURPOSE });
  assert.equal(calls.proofs.length, 1);
  assert.deepEqual(calls.consumes[0], {
    challengeId: "challenge-1", ownerUid: "owner-uid-1",
    purpose: COMPANY_OWNER_RECOVERY_PURPOSE, expectedVersion: 3, consumedAt: 1000
  });
});

test("rejects missing, expired, consumed, wrong-owner and wrong-purpose challenges", async () => {
  const variants = [
    null,
    { ...base, expiresAt: 1000 },
    { ...base, consumedAt: 900 },
    { ...base, ownerUid: "another-owner" },
    { ...base, purpose: "login" }
  ];
  for (const challenge of variants) {
    const { verify, calls } = setup({ challenge });
    const result = await verify({ challengeId: "challenge-1", ownerUid: "owner-uid-1", proof: "synthetic-proof" });
    assert.equal(result.verified, false);
    assert.equal(calls.proofs.length, 0);
    assert.equal(calls.consumes.length, 0);
  }
});

test("rejects invalid proof and never consumes the challenge", async () => {
  const { verify, calls } = setup({ proofMatches: false });
  assert.equal((await verify({ challengeId: "challenge-1", ownerUid: "owner-uid-1", proof: "wrong" })).verified, false);
  assert.equal(calls.consumes.length, 0);
});

test("fails closed when lookup, proof verification or atomic consumption fails", async () => {
  for (const options of [{ readError: true }, { verifyError: true }, { consumeError: true }, { consumeResult: false }]) {
    const { verify } = setup(options);
    const result = await verify({ challengeId: "challenge-1", ownerUid: "owner-uid-1", proof: "synthetic-proof" });
    assert.deepEqual(result, { verified: false, reason: "The recovery request could not be verified." });
  }
});

test("binds challenges to the exact owner and rejects malformed inputs", async () => {
  const { verify, calls } = setup();
  for (const input of [
    {}, { challengeId: "challenge-1", ownerUid: "other", proof: "synthetic-proof" },
    { challengeId: "challenge-1", ownerUid: "owner-uid-1", proof: "" },
    { challengeId: "challenge-1", ownerUid: "owner-uid-1", proof: "x".repeat(2049) }
  ]) {
    assert.equal((await verify(input)).verified, false);
  }
  // The valid-but-wrong owner UID is checked against the stored challenge,
  // so one trusted lookup is expected; no proof verification or consumption follows.
  assert.equal(calls.reads.length, 1);
  assert.equal(calls.proofs.length, 0);
  assert.equal(calls.consumes.length, 0);
});

test("requires all trusted server adapters", () => {
  assert.throws(() => createRecoveryChallengeVerifier({}), /required/);
});
