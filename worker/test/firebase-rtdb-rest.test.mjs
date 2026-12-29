import test from "node:test";
import assert from "node:assert/strict";
import { createFirebaseRtdbRestAdapter } from "../src/firebase-rtdb-rest.js";

function response(status, body, headers = {}) {
  return new Response(body === undefined ? null : JSON.stringify(body), { status, headers });
}
function setup(fetchImpl) {
  const seen = [];
  const adapter = createFirebaseRtdbRestAdapter({
    databaseUrl: "https://public-service-11054-default-rtdb.firebaseio.com",
    getAccessToken: async () => "synthetic-server-access-token-123456",
    fetchImpl: async (url, options) => {
      seen.push({ url, options });
      return fetchImpl(url, options, seen.length);
    }
  });
  return { adapter, seen };
}

test("reads a trusted RTDB path with bearer token and no-store", async () => {
  const { adapter, seen } = setup(async () => response(200, { active: true }));
  assert.deepEqual(await adapter.readRecord("pushSubscriptions/uid_1"), { active: true });
  assert.match(seen[0].url, /pushSubscriptions\/uid_1\.json$/);
  assert.equal(seen[0].options.headers.get("authorization"), "Bearer synthetic-server-access-token-123456");
  assert.equal(seen[0].options.cache, "no-store");
  assert.equal(seen[0].options.headers.get("x-firebase-etag"), "true");
});

test("uses ETag conditional PUT for atomic record update", async () => {
  const { adapter, seen } = setup(async (url, options) => {
    if (options.method === "GET") return response(200, { count: 1 }, { etag: '"v1"' });
    return response(200, { count: 2 });
  });
  const result = await adapter.transactionRecord("pushSubscriptions/uid_1/device_1", current => ({ count: current.count + 1 }));
  assert.equal(result.committed, true);
  assert.deepEqual(result.snapshot, { count: 2 });
  assert.equal(seen[1].options.method, "PUT");
  assert.equal(seen[1].options.headers.get("if-match"), '"v1"');
  assert.deepEqual(JSON.parse(seen[1].options.body), { count: 2 });
});

test("re-reads after ETag conflict before retrying", async () => {
  const { adapter, seen } = setup(async (url, options, call) => {
    if (call === 1) return response(200, { count: 1 }, { etag: '"v1"' });
    if (call === 2) return response(412, null);
    if (call === 3) return response(200, { count: 5 }, { etag: '"v2"' });
    return response(200, { count: 6 });
  });
  const result = await adapter.transactionRecord("pushSubscriptions/uid_1/device_1", current => ({ count: current.count + 1 }));
  assert.equal(result.committed, true);
  assert.deepEqual(result.snapshot, { count: 6 });
  assert.equal(seen.length, 4);
});

test("does not write when transaction updater returns undefined", async () => {
  const { adapter, seen } = setup(async () => response(200, { active: false }, { etag: '"v1"' }));
  const result = await adapter.transactionRecord("pushSubscriptions/uid_1/device_1", () => undefined);
  assert.equal(result.committed, false);
  assert.equal(seen.length, 1);
});

test("fails closed when the database does not return an ETag", async () => {
  const { adapter } = setup(async () => response(200, null));
  await assert.rejects(adapter.transactionRecord("pushSubscriptions/uid_1/device_1", () => ({ active: true })), /ETag/);
});

test("rejects non-HTTPS, unapproved hosts and unsafe paths", async () => {
  assert.throws(() => createFirebaseRtdbRestAdapter({
    databaseUrl: "http://localhost:9000",
    getAccessToken: async () => "synthetic-server-access-token-123456"
  }), TypeError);
  const { adapter } = setup(async () => response(200, null));
  await assert.rejects(adapter.readRecord("../users"), TypeError);
});

test("rejects missing trusted access-token provider", () => {
  assert.throws(() => createFirebaseRtdbRestAdapter({
    databaseUrl: "https://public-service-11054-default-rtdb.firebaseio.com"
  }), TypeError);
});
