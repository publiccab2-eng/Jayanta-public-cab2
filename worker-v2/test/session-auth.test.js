import test from "node:test";
import assert from "node:assert/strict";
import { createSessionAuthenticator } from "../src/auth/session-auth.js";

const claims = (overrides = {}) => ({
  role: "customer", roles: ["customer"], pcAuthVersion: 4,
  accountId: "acct-1", panel: "customer", ...overrides
});
const account = (overrides = {}) => ({
  accountId: "acct-1", accountPath: "accounts/acct-1",
  firebaseUid: "uid-1", authVersion: 4,
  roles: ["customer"], active: true, ...overrides
});
function setup({ verifiedClaims = claims(), accountRecord = account(), uid = "uid-1" } = {}) {
  const calls = [];
  const repository = {
    async findSessionAccountByUid(value) {
      calls.push(value);
      return accountRecord;
    }
  };
  const authenticate = createSessionAuthenticator({
    repository,
    now: () => 123456,
    verifyToken: async (token, options) => {
      assert.equal(token, "signed-token");
      assert.equal(options.projectId, "public-service-11054");
      assert.equal(options.now, 123456);
      return { uid, claims: verifiedClaims };
    }
  });
  return { authenticate, calls };
}

test("requires a repository and a token verifier", () => {
  assert.throws(() => createSessionAuthenticator({ repository: {} }), /repository/);
  assert.throws(() => createSessionAuthenticator({
    repository: { findSessionAccountByUid() {} }, verifyToken: null
  }), /verifier/);
});

test("accepts a valid session and returns a frozen server-side principal", async () => {
  const { authenticate, calls } = setup();
  const principal = await authenticate("signed-token");
  assert.deepEqual(calls, ["uid-1"]);
  assert.deepEqual(principal, {
    uid: "uid-1", accountId: "acct-1", accountPath: "accounts/acct-1",
    role: "customer", roles: ["customer"], authVersion: 4
  });
  assert.equal(Object.isFrozen(principal), true);
  assert.equal(Object.isFrozen(principal.roles), true);
});

test("rejects missing, disabled, or UID-mismatched accounts", async () => {
  for (const accountRecord of [
    null, account({ active: false }), account({ firebaseUid: "other-uid" })
  ]) {
    const { authenticate } = setup({ accountRecord });
    await assert.rejects(authenticate("signed-token"));
  }
});

test("rejects stale authVersion and mismatched identity claims", async () => {
  const variants = [
    { accountRecord: account({ authVersion: 5 }) },
    { verifiedClaims: claims({ pcAuthVersion: 3 }) },
    { verifiedClaims: claims({ accountId: "other" }) },
    { verifiedClaims: claims({ panel: "driver" }) }
  ];
  for (const variant of variants) {
    const { authenticate } = setup(variant);
    await assert.rejects(authenticate("signed-token"));
  }
});

test("rejects unassigned, unknown and malformed role claims", async () => {
  for (const verifiedClaims of [
    claims({ role: "driver", roles: ["driver"] }),
    claims({ role: "unknown", roles: ["unknown"] }),
    claims({ roles: "customer" })
  ]) {
    const { authenticate } = setup({ verifiedClaims });
    await assert.rejects(authenticate("signed-token"));
  }
});

test("rejects malformed verifier output before repository lookup", async () => {
  let lookedUp = false;
  const authenticate = createSessionAuthenticator({
    repository: { async findSessionAccountByUid() { lookedUp = true; return account(); } },
    verifyToken: async () => ({ uid: "", claims: {} })
  });
  await assert.rejects(authenticate("signed-token"));
  assert.equal(lookedUp, false);
});


test("rejects stale, incomplete, duplicate and unknown role-set claims", async () => {
  const variants = [
    claims({ roles: ["customer", "driver"] }),
    claims({ roles: [] }),
    claims({ roles: ["customer", "customer"] }),
    claims({ roles: ["customer", "unknown"] }),
    claims({ role: "customer", roles: ["driver"] })
  ];
  for (const verifiedClaims of variants) {
    const { authenticate } = setup({ verifiedClaims });
    await assert.rejects(authenticate("signed-token"));
  }
});

test("rejects malformed or duplicate roles in the current account record", async () => {
  for (const roles of [
    [], ["customer", "customer"], ["customer", "unknown"], [1]
  ]) {
    const { authenticate } = setup({ accountRecord: account({ roles }) });
    await assert.rejects(authenticate("signed-token"));
  }
});

test("accepts exact role sets independent of ordering", async () => {
  const accountRecord = account({ roles: ["customer", "driver"] });
  const verifiedClaims = claims({
    roles: ["driver", "customer"]
  });
  const { authenticate } = setup({ accountRecord, verifiedClaims });
  const principal = await authenticate("signed-token");
  assert.deepEqual(principal.roles, ["customer", "driver"]);
});
