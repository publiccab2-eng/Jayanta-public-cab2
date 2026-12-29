import test from "node:test";
import assert from "node:assert/strict";
import { createFirebaseBackedPushSubscriptionHandler } from "../src/firebase-push-subscription-runtime.js";

function response(status, body, headers = {}) {
  return new Response(body === undefined ? null : JSON.stringify(body), { status, headers });
}
test("wires verified account identity to Firebase RTDB UID-scoped subscription path", async () => {
  const calls = [];
  const handler = createFirebaseBackedPushSubscriptionHandler({
    databaseUrl: "https://public-service-11054-default-rtdb.firebaseio.com",
    getAccessToken: async () => "synthetic-server-access-token-123456",
    verifyIdToken: async token => {
      assert.equal(token, "good-token");
      return { uid: "firebase-driver-uid" };
    },
    resolveAccount: async uid => ({ uid, role: "driver", recordId: "driver-record-1", status: "active" }),
    authorizePermission: async ({ role, permission }) => role === "driver" && permission === "push.subscription.write",
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      if (options.method === "GET") return response(200, null, { etag: '"v1"' });
      return response(200, JSON.parse(options.body));
    },
    now: () => 12345
  });
  const request = new Request("https://publiccab.example/api/push/subscriptions", {
    method: "POST",
    headers: { authorization: "Bearer good-token", "content-type": "application/json" },
    body: JSON.stringify({
      subscription: {
        endpoint: "https://push.example.net/send/test-token",
        keys: { p256dh: "A".repeat(40), auth: "B".repeat(24) }
      },
      uid: "attacker",
      role: "admin"
    })
  });
  const result = await handler(request);
  assert.equal(result.status, 201);
  assert.equal(calls.length, 2);
  assert.match(calls[0].url, /pushSubscriptions\/firebase-driver-uid\/[a-f0-9]{64}\.json$/);
  assert.equal(calls[1].options.method, "PUT");
  const stored = JSON.parse(calls[1].options.body);
  assert.equal(stored.uid, "firebase-driver-uid");
  assert.equal(stored.role, "driver");
  assert.equal(stored.active, true);
});
