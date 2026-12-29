import test from "node:test";
import assert from "node:assert/strict";
import { createPushSubscriptionHandler } from "../src/push-subscription-routes.js";

const identity = Object.freeze({ uid: "verified-uid", role: "driver", recordId: "driver-1", permission: "push.subscription.write" });
const subscription = {
  endpoint: "https://fcm.googleapis.com/fcm/send/example-token",
  keys: { p256dh: "A".repeat(40), auth: "B".repeat(24) }
};

function setup(overrides = {}) {
  const calls = [];
  const store = {
    async upsert(account, record) { calls.push(["upsert", account, record]); return { subscriptionId: "a".repeat(64), active: true }; },
    async deactivate(account, endpoint) { calls.push(["deactivate", account, endpoint]); return { deactivated: true }; },
    async listActive(account) { calls.push(["list", account]); return [{ subscriptionId: "a".repeat(64) }]; },
    ...overrides.store
  };
  const authorizeRequest = overrides.authorizeRequest || (async ({ authorization, permission }) => {
    calls.push(["authorize", authorization, permission]);
    if (authorization !== "Bearer verified-token") {
      const error = new Error("denied"); error.status = 403; throw error;
    }
    return identity;
  });
  return { handler: createPushSubscriptionHandler({ authorizeRequest, store, now: () => 1234 }), calls };
}

function request(method, body, authorization = "Bearer verified-token", contentType = "application/json") {
  return new Request("https://publiccab.example/api/push/subscriptions", {
    method,
    headers: { authorization, "content-type": contentType },
    ...(body === undefined ? {} : { body: JSON.stringify(body) })
  });
}

test("POST stores subscription only under verified UID and role", async () => {
  const { handler, calls } = setup();
  const response = await handler(request("POST", { subscription, uid: "attacker", role: "admin" }));
  assert.equal(response.status, 201);
  const record = calls.find(call => call[0] === "upsert")[2];
  assert.equal(record.uid, identity.uid);
  assert.equal(record.role, identity.role);
  assert.equal(record.createdAt, 1234);
  assert.equal(record.active, true);
});

test("GET requires verified identity and returns only that account's active records", async () => {
  const { handler, calls } = setup();
  const response = await handler(request("GET"));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).subscriptions.length, 1);
  assert.deepEqual(calls[0], ["authorize", "Bearer verified-token", "push.subscription.read"]);
  assert.equal(calls[1][0], "list");
  assert.equal(calls[1][1], identity);
});

test("DELETE deactivates endpoint under verified UID", async () => {
  const { handler, calls } = setup();
  const response = await handler(request("DELETE", { endpoint: subscription.endpoint, uid: "other" }));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).deactivated, true);
  assert.equal(calls[1][0], "deactivate");
  assert.equal(calls[1][1], identity);
});

test("rejects missing or invalid bearer token before store access", async () => {
  const { handler, calls } = setup();
  const response = await handler(request("GET", undefined, "Bearer forged"));
  assert.equal(response.status, 403);
  assert.equal(calls.length, 1);
});

test("rejects malformed JSON and wrong content type", async () => {
  const { handler } = setup();
  const badJson = new Request("https://publiccab.example/api/push/subscriptions", {
    method: "POST", headers: { authorization: "Bearer verified-token", "content-type": "application/json" }, body: "{"
  });
  assert.equal((await handler(badJson)).status, 400);
  assert.equal((await handler(request("POST", { subscription }, "Bearer verified-token", "text/plain"))).status, 415);
});

test("does not accept client-provided UID, role, or permission as authority", async () => {
  const { handler, calls } = setup();
  await handler(request("POST", { subscription, uid: "attacker", role: "admin", permission: "admin.all" }));
  assert.equal(calls[0][2], "push.subscription.write");
});

test("returns 404 for unrelated paths and 405 for unsupported methods", async () => {
  const { handler } = setup();
  const other = new Request("https://publiccab.example/other");
  assert.equal((await handler(other)).status, 404);
  const patch = new Request("https://publiccab.example/api/push/subscriptions", { method: "PATCH" });
  assert.equal((await handler(patch)).status, 405);
});

test("uses no-store response headers", async () => {
  const { handler } = setup();
  const response = await handler(request("GET"));
  assert.equal(response.headers.get("cache-control"), "no-store");
});
