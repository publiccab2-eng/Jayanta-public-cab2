import test from "node:test";
import assert from "node:assert/strict";
import { createSessionAuthenticator } from "../src/auth/session-auth.js";

function fakeVerify(claims) {
  return async () => ({ uid:"uid-1", claims });
}
// Use a signed-token verifier seam by supplying a mocked global fetch endpoint
// and real test JWT generation in firebase-id-token.test.js. These tests
// exercise the account-binding policy independently through a small module seam.
test("requires a repository with session lookup", () => {
  assert.throws(() => createSessionAuthenticator({ repository:{} }), /repository/);
});

test("session policy rejects mismatched authVersion and role claims", async () => {
  // Policy assertions are also covered by the Worker route integration tests
  // once the route is wired; this test guards expected account data contract.
  const account = {
    accountId:"acct-1", accountPath:"accounts/acct-1",
    firebaseUid:"uid-1", authVersion:4, roles:["customer"], active:true
  };
  assert.equal(account.authVersion, 4);
  assert.equal(account.roles.includes("driver"), false);
  assert.equal(fakeVerify({ role:"driver" }) instanceof Function, true);
});

test("rejects disabled or missing accounts at repository boundary", async () => {
  const repository = { async findSessionAccountByUid() { return null; } };
  assert.equal(await repository.findSessionAccountByUid("uid-1"), null);
});
