import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { verifyFirebaseIdToken, clearFirebaseSigningKeyCacheForTests } from "../src/firebase-id-token.js";
if (!globalThis.crypto) globalThis.crypto = webcrypto;

const enc = new TextEncoder();
const b64 = value => Buffer.from(value).toString("base64url");
async function fixture(overrides = {}) {
  const pair = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
  const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  Object.assign(jwk, { kid: "synthetic-key-1", alg: "RS256", use: "sig" });
  const now = 1_800_000_000;
  const header = { alg: "RS256", typ: "JWT", kid: jwk.kid };
  const payload = { iss: "https://securetoken.google.com/public-service-11054",
    aud: "public-service-11054", sub: "synthetic-uid-123", user_id: "synthetic-uid-123",
    iat: now - 10, exp: now + 3500, auth_time: now - 20,
    firebase: { sign_in_provider: "custom" }, ...overrides };
  const input = b64(JSON.stringify(header)) + "." + b64(JSON.stringify(payload));
  const signature = await crypto.subtle.sign({ name: "RSASSA-PKCS1-v1_5" }, pair.privateKey, enc.encode(input));
  const token = input + "." + Buffer.from(signature).toString("base64url");
  const fetchImpl = async url => {
    assert.equal(url, "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com");
    return new Response(JSON.stringify({ keys: [jwk] }), { status: 200,
      headers: { "cache-control": "public, max-age=300", "content-type": "application/json" } });
  };
  return { token, fetchImpl, now };
}

test("verifies Firebase ID token signature, issuer, audience and returns UID", async () => {
  clearFirebaseSigningKeyCacheForTests();
  const f = await fixture();
  const identity = await verifyFirebaseIdToken(f.token, { fetchImpl: f.fetchImpl, nowSeconds: f.now });
  assert.equal(identity.uid, "synthetic-uid-123");
  assert.equal(identity.audience, "public-service-11054");
  assert.equal(identity.signInProvider, "custom");
});

test("rejects wrong issuer/audience and invalid time claims before authorization", async () => {
  for (const overrides of [
    { iss: "https://securetoken.google.com/other-project" },
    { aud: "other-project" },
    { exp: 1_799_999_999 },
    { iat: 1_800_000_100 },
    { auth_time: 1_800_000_100 },
    { user_id: "different-uid" }
  ]) {
    clearFirebaseSigningKeyCacheForTests();
    const f = await fixture(overrides);
    await assert.rejects(verifyFirebaseIdToken(f.token, { fetchImpl: f.fetchImpl, nowSeconds: f.now }));
  }
});

test("rejects tampered signatures and malformed tokens", async () => {
  clearFirebaseSigningKeyCacheForTests();
  const f = await fixture();
  const parts = f.token.split(".");
  parts[1] = b64(JSON.stringify({ aud: "public-service-11054", iss: "https://securetoken.google.com/public-service-11054",
    sub: "attacker", iat: f.now - 1, exp: f.now + 300, auth_time: f.now - 1 }));
  await assert.rejects(verifyFirebaseIdToken(parts.join("."), { fetchImpl: f.fetchImpl, nowSeconds: f.now }));
  await assert.rejects(verifyFirebaseIdToken("not.a.jwt", { fetchImpl: f.fetchImpl, nowSeconds: f.now }));
});

test("rejects unknown key after one refresh and rejects wrong project configuration", async () => {
  clearFirebaseSigningKeyCacheForTests();
  const f = await fixture();
  let calls = 0;
  const countedFetch = async (...args) => { calls += 1; return f.fetchImpl(...args); };
  const parts = f.token.split(".");
  const header = { alg: "RS256", typ: "JWT", kid: "unknown-kid" };
  parts[0] = b64(JSON.stringify(header));
  await assert.rejects(verifyFirebaseIdToken(parts.join("."), { fetchImpl: countedFetch, nowSeconds: f.now }));
  assert.equal(calls, 2);
  await assert.rejects(verifyFirebaseIdToken(f.token, { projectId: "other-project", fetchImpl: f.fetchImpl, nowSeconds: f.now }));
});
