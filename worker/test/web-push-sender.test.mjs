import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { createWebPushSender } from "../src/web-push-sender.js";

if (!globalThis.crypto?.subtle) Object.defineProperty(globalThis, "crypto", { value: webcrypto, configurable: true });

function b64url(bytes) {
  return Buffer.from(bytes).toString("base64url");
}

async function vapidFixture() {
  const pair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]
  );
  const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  const point = new Uint8Array(65);
  point[0] = 4;
  point.set(Buffer.from(jwk.x, "base64url"), 1);
  point.set(Buffer.from(jwk.y, "base64url"), 33);
  return { publicKey: b64url(point), privateKey: jwk.d };
}

async function subscriptionFixture() {
  const pair = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]
  );
  return {
    endpoint: "https://push.example.net/send/device-token",
    keys: {
      p256dh: b64url(new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey))),
      auth: b64url(crypto.getRandomValues(new Uint8Array(16)))
    }
  };
}

async function configuredSender(fetchImpl) {
  const vapid = await vapidFixture();
  return createWebPushSender({
    vapidPublicKey: vapid.publicKey,
    vapidPrivateKey: vapid.privateKey,
    vapidSubject: "mailto:push@publiccab.example",
    fetchImpl,
    now: () => 1_800_000_000_000
  });
}

test("sends encrypted POST with VAPID and Web Push headers", async () => {
  const subscription = await subscriptionFixture();
  let captured;
  const send = await configuredSender(async (url, init) => {
    captured = { url, init };
    return new Response(null, { status: 201 });
  });
  const result = await send(subscription, JSON.stringify({ title: "Public Cab", body: "A notice" }), {
    ttl: 120, urgency: "high", topic: "notice_123"
  });
  assert.deepEqual(result, { delivered: true, status: 201 });
  assert.equal(captured.url, subscription.endpoint);
  assert.equal(captured.init.method, "POST");
  assert.match(captured.init.headers.get("Authorization"), /^vapid t=/);
  assert.equal(captured.init.headers.get("Content-Encoding"), "aes128gcm");
  assert.equal(captured.init.headers.get("TTL"), "120");
  assert.equal(captured.init.headers.get("Urgency"), "high");
  assert.equal(captured.init.headers.get("Topic"), "notice_123");
  assert.ok(captured.init.body instanceof Uint8Array);
  assert.equal(captured.init.redirect, "error");
});

test("marks expired endpoints for deactivation and rate limits as retryable", async () => {
  const subscription = await subscriptionFixture();
  const expired = await configuredSender(async () => new Response(null, { status: 410 }));
  assert.deepEqual(await expired(subscription, "x"), {
    delivered: false, deactivateSubscription: true, status: 410
  });
  const throttled = await configuredSender(async () => new Response(null, { status: 429 }));
  assert.deepEqual(await throttled(subscription, "x"), {
    delivered: false, retryable: true, status: 429
  });
});

test("rejects unsafe endpoints, payloads and delivery options before fetch", async () => {
  let calls = 0;
  const send = await configuredSender(async () => {
    calls += 1;
    return new Response(null, { status: 201 });
  });
  const subscription = await subscriptionFixture();
  await assert.rejects(send({ ...subscription, endpoint: "http://localhost/private" }, "x"), /public HTTPS/i);
  await assert.rejects(send(subscription, "x", { ttl: -1 }), /TTL/i);
  await assert.rejects(send(subscription, "x", { urgency: "urgent" }), /urgency/i);
  await assert.rejects(send(subscription, "x", { topic: "bad topic" }), /topic/i);
  assert.equal(calls, 0);
});

test("does not leak push-service response body and reports network failure as retryable", async () => {
  const subscription = await subscriptionFixture();
  const send = await configuredSender(async () => { throw new Error("secret endpoint response"); });
  await assert.rejects(send(subscription, "x"), error =>
    error.status === 503 && error.retryable === true && !error.message.includes("secret endpoint response")
  );
});
