import test from "node:test";
import assert from "node:assert/strict";
import { createAuthorizationMiddleware } from "../src/authorization-middleware.js";

const activeAccount = {
  uid: "uid-customer-a",
  role: "customer",
  recordId: "customer-record-a",
  status: "active"
};

function setup({ identity = { uid: activeAccount.uid }, account = activeAccount,
  verifyError = null, permissionResult = true } = {}) {
  const calls = { verified: [], resolved: [], policy: [] };
  const authorize = createAuthorizationMiddleware({
    verifyIdToken: async token => {
      calls.verified.push(token);
      if (verifyError) throw verifyError;
      return identity;
    },
    resolveAccount: async uid => {
      calls.resolved.push(uid);
      return account;
    },
    authorizePermission: async context => {
      calls.policy.push(context);
      return permissionResult;
    }
  });
  return { authorize, calls };
}

test("allows an active, authoritatively mapped owner with an explicit permission", async () => {
  const { authorize, calls } = setup();
  const result = await authorize({ authorization: "Bearer synthetic-token", permission: "customer.booking.read",
    resourceOwnerUid: "uid-customer-a" });
  assert.equal(result.uid, "uid-customer-a");
  assert.equal(result.role, "customer");
  assert.equal(result.recordId, "customer-record-a");
  assert.equal(calls.verified[0], "synthetic-token");
  assert.equal(calls.resolved[0], "uid-customer-a");
  assert.equal(calls.policy.length, 1);
  assert.equal(calls.policy[0].isOwner, true);
});

test("denies missing, malformed and invalid bearer tokens", async () => {
  const { authorize, calls } = setup();
  for (const authorization of [undefined, "", "Basic abc", "Bearer ", "Bearer token extra"]) {
    await assert.rejects(authorize({ authorization, permission: "customer.profile.read" }), { status: 403 });
  }
  assert.equal(calls.verified.length, 0);
});

test("denies invalid or expired verified tokens", async () => {
  const { authorize } = setup({ verifyError: new Error("expired") });
  await assert.rejects(authorize({ authorization: "Bearer synthetic-token", permission: "customer.profile.read" }),
    { status: 403, message: "Authentication token is invalid or expired." });
});

test("denies absent, mismatched, inactive or unknown-role account mappings", async () => {
  const badAccounts = [null,
    { ...activeAccount, uid: "different-uid" },
    { ...activeAccount, status: "suspended" },
    { ...activeAccount, role: "root" },
    { ...activeAccount, recordId: "" }
  ];
  for (const account of badAccounts) {
    const { authorize, calls } = setup({ account });
    await assert.rejects(authorize({ authorization: "Bearer synthetic-token", permission: "customer.profile.read" }),
      { status: 403 });
    assert.equal(calls.policy.length, 0);
  }
});

test("denies cross-owner access unless the route explicitly opts in and policy grants it", async () => {
  const args = { authorization: "Bearer synthetic-token", permission: "company.support.read",
    resourceOwnerUid: "uid-customer-b" };
  const denied = setup();
  await assert.rejects(denied.authorize(args), { status: 403, message: "This account does not own the requested resource." });
  assert.equal(denied.calls.policy.length, 0);

  const allowed = setup({ account: { uid: activeAccount.uid, role: "admin", recordId: "company-record", status: "active" } });
  const result = await allowed.authorize({ ...args, allowCrossOwner: true });
  assert.equal(result.role, "admin");
  assert.equal(allowed.calls.policy[0].resourceOwnerUid, "uid-customer-b");
  assert.equal(allowed.calls.policy[0].isOwner, false);
  assert.equal(allowed.calls.policy[0].allowCrossOwner, true);
});

test("denies missing permission and policy errors or non-true policy results", async () => {
  const missing = setup();
  await assert.rejects(missing.authorize({ authorization: "Bearer synthetic-token" }), { status: 403 });
  for (const permissionResult of [false, null, 1, "true"]) {
    const { authorize } = setup({ permissionResult });
    await assert.rejects(authorize({ authorization: "Bearer synthetic-token", permission: "driver.trip.read" }),
      { status: 403 });
  }
});

test("does not trust role or record ID supplied by the caller", async () => {
  const { authorize, calls } = setup();
  const result = await authorize({ authorization: "Bearer synthetic-token", permission: "customer.profile.read",
    role: "admin", recordId: "other-user", uid: "uid-customer-b" });
  assert.equal(result.role, "customer");
  assert.equal(result.recordId, "customer-record-a");
  assert.equal(result.uid, "uid-customer-a");
  assert.equal(calls.resolved[0], "uid-customer-a");
});

test("does not return private account fields after successful authorization", async () => {
  const privateAccount = {
    ...activeAccount,
    passwordHash: "synthetic-private-hash",
    privatePhoneIndex: "synthetic-index",
    kycDocumentPath: "private/driver/document"
  };
  const { authorize, calls } = setup({ account: privateAccount });
  const result = await authorize({
    authorization: "Bearer synthetic-token",
    permission: "customer.profile.read"
  });

  assert.deepEqual(result, {
    uid: "uid-customer-a",
    role: "customer",
    recordId: "customer-record-a",
    permission: "customer.profile.read"
  });
  assert.equal(JSON.stringify(result).includes("synthetic-private-hash"), false);
  assert.equal(JSON.stringify(result).includes("synthetic-index"), false);
  assert.equal(JSON.stringify(result).includes("private/driver/document"), false);
  assert.equal(calls.policy[0].account, privateAccount);
});
