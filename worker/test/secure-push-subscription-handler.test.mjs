import test from "node:test";
import assert from "node:assert/strict";
import { createSecurePushSubscriptionHandler } from "../src/secure-push-subscription-handler.js";

const tokenIdentity = Object.freeze({ uid: "firebase-driver-uid", claims: Object.freeze({ aud: "public-service-11054" }) });
const account = Object.freeze({ uid: tokenIdentity.uid, role: "driver", recordId: "DRV_1234567890", status: "active" });
const subscription = {
  endpoint: "https://push.example.net/send/secure-test",
  keys: { p256dh: "A".repeat(40), auth: "B".repeat(24) }
};

function request(method = "GET", body) {
  return new Request("https://publiccab.example/api/push/subscriptions", {
    method,
    headers: { authorization: "Bearer synthetic-valid-token", "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
}

function setup({ permitted = true, accountRecord = account } = {}) {
  const calls = [];
  const store = {
    async upsert(identity, record) { calls.push(["upsert", identity, record]); return { subscriptionId: "c".repeat(64) }; },
    async deactivate(identity, endpoint) { calls.push(["deactivate", identity, endpoint]); return { deactivated: true }; },
    async listActive(identity) { calls.push(["list", identity]); return []; }
  };
  const handler = createSecurePushSubscriptionHandler({
    verifyIdToken: async token => {
      calls.push(["verify", token]);
      if (token !== "synthetic-valid-token") throw new Error("invalid token");
      return tokenIdentity;
    },
    resolveAccount: async uid => {
      calls.push(["resolveAccount", uid]);
      return accountRecord;
    },
    authorizePermission: async context => {
      calls.push(["authorizePermission", context.role, context.permission, context.isOwner]);
      return permitted === true;
    },
    store,
    now: () => 4567
  });
  return { handler, calls };
}

test("composes Firebase identity, authoritative role, permission policy and UID-scoped store", async () => {
  const { handler, calls } = setup();
  const response = await handler(request("POST", { subscription, uid: "attacker", role: "admin" }));
  assert.equal(response.status, 201);
  assert.deepEqual(calls.slice(0, 3), [
    ["verify", "synthetic-valid-token"],
    ["resolveAccount", tokenIdentity.uid],
    ["authorizePermission", "driver", "push.subscription.write", true]
  ]);
  const saved = calls.find(call => call[0] === "upsert");
  assert.equal(saved[1].uid, tokenIdentity.uid);
  assert.equal(saved[1].role, "driver");
  assert.equal(saved[2].uid, tokenIdentity.uid);
  assert.equal(saved[2].role, "driver");
});

test("denies when the authoritative account mapping is absent", async () => {
  const { handler, calls } = setup({ accountRecord: null });
  const response = await handler(request("GET"));
  assert.equal(response.status, 403);
  assert.equal(calls.some(call => ["list", "upsert", "deactivate"].includes(call[0])), false);
});

test("denies when server-side permission policy rejects the operation", async () => {
  const { handler, calls } = setup({ permitted: false });
  const response = await handler(request("GET"));
  assert.equal(response.status, 403);
  assert.equal(calls.some(call => call[0] === "list"), false);
});

test("denies invalid Firebase ID token before account lookup", async () => {
  const { handler, calls } = setup();
  const invalid = new Request("https://publiccab.example/api/push/subscriptions", {
    headers: { authorization: "Bearer forged-token" }
  });
  const response = await handler(invalid);
  assert.equal(response.status, 403);
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], "verify");
});

test("requires trusted account, policy and store dependencies", () => {
  assert.throws(() => createSecurePushSubscriptionHandler({ store: {} }), TypeError);
});
