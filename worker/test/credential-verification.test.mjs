import test from "node:test";
import assert from "node:assert/strict";
import { createCredentialVerifier } from "../src/credential-verification.js";

const HASH = "$pbkdf2-sha256$synthetic-salt$synthetic-derived-key";

test("verifies only through the injected trusted hash verifier", async () => {
  const calls = [];
  const verify = createCredentialVerifier({
    readPasswordHash: async account => account.passwordHash,
    verifyPasswordHash: async input => {
      calls.push(input);
      return input.password === "synthetic-correct-password" && input.encodedHash === HASH;
    }
  });
  const result = await verify({
    account: { id: "synthetic-account", passwordHash: HASH },
    password: "synthetic-correct-password"
  });
  assert.deepEqual(result, { authenticated: true });
  assert.deepEqual(calls, [{ password: "synthetic-correct-password", encodedHash: HASH }]);
  assert.equal(Object.hasOwn(result, "password"), false);
  assert.equal(Object.hasOwn(result, "encodedHash"), false);
});

test("rejects wrong passwords without revealing account or hash details", async () => {
  const verify = createCredentialVerifier({
    readPasswordHash: async account => account.passwordHash,
    verifyPasswordHash: async () => false
  });
  const result = await verify({
    account: { id: "synthetic-account", passwordHash: HASH },
    password: "wrong-password"
  });
  assert.deepEqual(result, { authenticated: false, reason: "The supplied credentials are not valid." });
  assert.equal(JSON.stringify(result).includes(HASH), false);
});

test("fails closed for absent, malformed, or plaintext-looking credential values", async () => {
  for (const passwordHash of [undefined, null, "", "12345", 12345, {}, "x".repeat(2049)]) {
    let verifierCalled = false;
    const verify = createCredentialVerifier({
      readPasswordHash: async () => passwordHash,
      verifyPasswordHash: async () => { verifierCalled = true; return true; }
    });
    const result = await verify({ account: { id: "synthetic" }, password: "synthetic-password" });
    assert.equal(result.authenticated, false);
    assert.equal(verifierCalled, false);
  }
});

test("fails closed when trusted lookup or hash verification throws", async () => {
  const lookupFailure = createCredentialVerifier({
    readPasswordHash: async () => { throw new Error("private lookup detail"); },
    verifyPasswordHash: async () => true
  });
  assert.equal((await lookupFailure({ account: {}, password: "synthetic-password" })).authenticated, false);

  const verifierFailure = createCredentialVerifier({
    readPasswordHash: async () => HASH,
    verifyPasswordHash: async () => { throw new Error("private verifier detail"); }
  });
  assert.equal((await verifierFailure({ account: {}, password: "synthetic-password" })).authenticated, false);
});

test("rejects invalid input and missing trusted adapters", async () => {
  assert.throws(() => createCredentialVerifier({}), /required/);
  const verify = createCredentialVerifier({
    readPasswordHash: async () => HASH,
    verifyPasswordHash: async () => true
  });
  assert.equal((await verify({ account: null, password: "x" })).authenticated, false);
  assert.equal((await verify({ account: {}, password: "" })).authenticated, false);
  assert.equal((await verify({ account: {}, password: "x".repeat(1025) })).authenticated, false);
});
