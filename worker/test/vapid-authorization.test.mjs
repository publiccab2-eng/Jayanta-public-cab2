import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { createVapidAuthorization, VAPID_MAX_TOKEN_LIFETIME_SECONDS } from "../src/vapid-authorization.js";

if (!globalThis.crypto?.subtle) Object.defineProperty(globalThis, "crypto", { value: webcrypto, configurable: true });

function b64url(bytes) {
  return Buffer.from(bytes).toString("base64url");
}

async function fixture() {
  const pair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]
  );
  const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  const publicBytes = new Uint8Array(65);
  publicBytes[0] = 4;
  publicBytes.set(Buffer.from(jwk.x, "base64url"), 1);
  publicBytes.set(Buffer.from(jwk.y, "base64url"), 33);
  return {
    publicKey: b64url(publicBytes),
    privateKey: jwk.d,
    verifyKey: pair.publicKey
  };
}

function decodePart(part) {
  return JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
}

test("creates a VAPID header with endpoint-origin audience and bounded expiry", async () => {
  const keys = await fixture();
  const now = 1_800_000_000_000;
  const header = await createVapidAuthorization({
    endpoint: "https://push.example.net/send/abc",
    publicKey: keys.publicKey,
    privateKey: keys.privateKey,
    subject: "mailto:push@publiccab.example",
    now
  });
  assert.match(header, /^vapid t=/);
  const token = header.slice("vapid t=".length).split(", k=")[0];
  const [encodedHeader, encodedPayload, encodedSignature] = token.split(".");
  assert.deepEqual(decodePart(encodedHeader), { typ: "JWT", alg: "ES256" });
  const payload = decodePart(encodedPayload);
  assert.equal(payload.aud, "https://push.example.net");
  assert.equal(payload.exp, Math.floor(now / 1000) + VAPID_MAX_TOKEN_LIFETIME_SECONDS);
  assert.equal(payload.sub, "mailto:push@publiccab.example");
  assert.equal(Buffer.from(encodedSignature, "base64url").length, 64);
  assert.equal(await crypto.subtle.verify(
    { name: "ECDSA", hash: "SHA-256" }, keys.verifyKey,
    Buffer.from(encodedSignature, "base64url"),
    new TextEncoder().encode(encodedHeader + "." + encodedPayload)
  ), true);
  assert.ok(header.endsWith(", k=" + keys.publicKey));
});

test("rejects malformed key material, subject, endpoint and clock", async () => {
  const keys = await fixture();
  const base = {
    endpoint: "https://push.example.net/send/abc",
    publicKey: keys.publicKey,
    privateKey: keys.privateKey,
    subject: "mailto:push@publiccab.example",
    now: 1_800_000_000_000
  };
  await assert.rejects(createVapidAuthorization({ ...base, publicKey: "bad!" }), /invalid/i);
  await assert.rejects(createVapidAuthorization({ ...base, privateKey: "short" }), /length/i);
  await assert.rejects(createVapidAuthorization({ ...base, subject: "not-a-contact" }), /subject/i);
  await assert.rejects(createVapidAuthorization({ ...base, endpoint: "http://push.example.net/x" }), /HTTPS/i);
  await assert.rejects(createVapidAuthorization({ ...base, now: NaN }), /clock/i);
  const otherKeys = await fixture();
  await assert.rejects(createVapidAuthorization({
    ...base, publicKey: otherKeys.publicKey
  }), /do not match/i);
});

test("does not expose private key in the returned authorization header", async () => {
  const keys = await fixture();
  const header = await createVapidAuthorization({
    endpoint: "https://push.example.net/send/abc",
    publicKey: keys.publicKey,
    privateKey: keys.privateKey,
    subject: "https://publiccab.example/contact"
  });
  assert.equal(header.includes(keys.privateKey), false);
});
