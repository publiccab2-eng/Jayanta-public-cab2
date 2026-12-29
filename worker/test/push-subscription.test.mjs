import test from "node:test";
import assert from "node:assert/strict";
import { createPushSubscriptionRecord } from "../src/push-subscription.js";

const identity = { uid: "firebase-uid-123", role: "driver" };
const subscription = {
  endpoint: "https://fcm.googleapis.com/fcm/send/example-token",
  keys: { p256dh: "A".repeat(40), auth: "B".repeat(24) },
  expirationTime: null
};

test("creates a device record bound only to the verified identity", () => {
  const record = createPushSubscriptionRecord({ subscription, identity, now: 1234 });
  assert.equal(record.uid, identity.uid);
  assert.equal(record.role, "driver");
  assert.equal(record.endpoint, subscription.endpoint);
  assert.deepEqual(record.keys, subscription.keys);
  assert.equal(record.active, true);
  assert.equal(record.createdAt, 1234);
  assert.equal(Object.hasOwn(record, "expirationTime"), false);
});

test("does not accept caller-supplied UID or role as identity", () => {
  const record = createPushSubscriptionRecord({
    subscription,
    identity: { uid: "verified-uid", role: "customer" },
    now: 1234
  });
  assert.equal(record.uid, "verified-uid");
  assert.equal(record.role, "customer");
});

test("rejects missing or unsupported verified identity", () => {
  for (const value of [null, {}, { uid: "u", role: "root" }, { uid: "", role: "driver" }]) {
    assert.throws(() => createPushSubscriptionRecord({ subscription, identity: value }), {
      name: "PushSubscriptionValidationError"
    });
  }
});

test("rejects malformed, oversized and non-HTTPS endpoints", () => {
  for (const endpoint of ["not a url", "http://push.example.com/a", "https://localhost/a",
    "https://127.0.0.1/a", "https://192.168.1.2/a", "https://user:pass@push.example.com/a",
    "https://push.example.com/a#fragment", "https://push.example.com/" + "x".repeat(2100)]) {
    assert.throws(() => createPushSubscriptionRecord({
      subscription: { ...subscription, endpoint }, identity
    }), { name: "PushSubscriptionValidationError" });
  }
});

test("rejects malformed encryption keys", () => {
  for (const keys of [null, {}, { p256dh: "short", auth: "B".repeat(24) },
    { p256dh: "A".repeat(40), auth: "bad key!" }]) {
    assert.throws(() => createPushSubscriptionRecord({
      subscription: { ...subscription, keys }, identity
    }), { name: "PushSubscriptionValidationError" });
  }
});

test("rejects invalid timestamps and non-object subscriptions", () => {
  assert.throws(() => createPushSubscriptionRecord({ subscription: null, identity }));
  assert.throws(() => createPushSubscriptionRecord({ subscription, identity, now: NaN }));
});
