import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createFirebaseRtdbPushSubscriptionStore } from "../src/firebase-rtdb-push-subscription-store.js";

const identity = { uid: "uid_123", role: "driver" };
const record = {
  uid: identity.uid, role: identity.role,
  endpoint: "https://push.example.com/subscription/device-123",
  keys: { p256dh: "public-key", auth: "auth-secret" },
  createdAt: 100, updatedAt: 100, active: true
};
const digest = value => createHash("sha256").update(value, "utf8").digest("hex");

test("upsert uses UID-scoped hashed endpoint path and preserves original creation time", async () => {
  let observedPath, updater;
  const store = createFirebaseRtdbPushSubscriptionStore({
    readRecord: async () => null,
    transactionRecord: async (path, update) => {
      observedPath = path; updater = update;
      const next = update({ createdAt: 50 });
      assert.equal(next.createdAt, 50);
      return { committed: true };
    }
  });
  const result = await store.upsert(identity, record);
  assert.equal(observedPath, "pushSubscriptions/" + identity.uid + "/" + digest(record.endpoint));
  assert.equal(result.subscriptionId, digest(record.endpoint));
  assert.equal(result.active, true);
  assert.equal(typeof updater, "function");
});

test("rejects identity spoofing and mismatched subscription owner", async () => {
  const store = createFirebaseRtdbPushSubscriptionStore({
    readRecord: async () => null, transactionRecord: async () => ({ committed: true })
  });
  await assert.rejects(store.upsert({ uid: "someone-else", role: "driver" }, record), /does not match/);
  await assert.rejects(store.upsert({ uid: identity.uid, role: "customer" }, record), /does not match/);
  await assert.rejects(store.listActive({ uid: "../other", role: "driver" }), /verified identity/);
});

test("deactivate is scoped to caller UID and exact endpoint", async () => {
  let path;
  const store = createFirebaseRtdbPushSubscriptionStore({
    readRecord: async () => null,
    transactionRecord: async (p, updater) => {
      path = p;
      const next = updater(record);
      assert.equal(next.active, false);
      return { committed: true };
    }
  });
  const result = await store.deactivate(identity, record.endpoint);
  assert.equal(path, "pushSubscriptions/" + identity.uid + "/" + digest(record.endpoint));
  assert.equal(result.deactivated, true);
});

test("deactivate does not recreate missing or mismatched records", async () => {
  const store = createFirebaseRtdbPushSubscriptionStore({
    readRecord: async () => null,
    transactionRecord: async (_path, updater) => {
      assert.equal(updater(null), undefined);
      return { committed: false };
    }
  });
  assert.deepEqual(await store.deactivate(identity, record.endpoint), { deactivated: false });
});

test("listActive returns only structurally valid records owned by verified UID and role", async () => {
  const id = digest(record.endpoint);
  const store = createFirebaseRtdbPushSubscriptionStore({
    readRecord: async () => ({
      [id]: record,
      ["a".repeat(64)]: { ...record, uid: "other-user" },
      ["b".repeat(64)]: { ...record, role: "customer" },
      ["c".repeat(64)]: { ...record, active: false },
      unsafe: record
    }),
    transactionRecord: async () => ({ committed: true })
  });
  const result = await store.listActive(identity);
  assert.equal(result.length, 1);
  assert.equal(result[0].subscriptionId, id);
  assert.deepEqual(result[0].keys, record.keys);
});

test("requires trusted server database adapters", () => {
  assert.throws(() => createFirebaseRtdbPushSubscriptionStore({ readRecord: async () => null }),
    /Trusted RTDB/);
});
