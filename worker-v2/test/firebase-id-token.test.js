import test from "node:test";
import assert from "node:assert/strict";
import {
  verifyFirebaseIdToken, resetFirebaseJwksCacheForTests
} from "../src/auth/firebase-id-token.js";

const projectId = "public-service-11054";
const now = 1_800_000_000_000;
const b64u = bytes => Buffer.from(bytes).toString("base64url");
const jsonPart = value => b64u(Buffer.from(JSON.stringify(value)));

async function fixture(overrides = {}) {
  const pair = await crypto.subtle.generateKey({
    name: "RSASSA-PKCS1-v1_5", modulusLength: 2048,
    publicExponent: new Uint8Array([1,0,1]), hash: "SHA-256"
  }, true, ["sign", "verify"]);
  const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  jwk.kid = "test-key-1";
  jwk.use = "sig";
  jwk.alg = "RS256";
  const header = { alg: "RS256", typ: "JWT", kid: jwk.kid };
  const payload = {
    iss: `https://securetoken.google.com/${projectId}`,
    aud: projectId, sub: "firebase-uid-1",
    iat: Math.floor(now / 1000) - 10,
    exp: Math.floor(now / 1000) + 3500,
    auth_time: Math.floor(now / 1000) - 20,
    ...overrides
  };
  const input = jsonPart(header) + "." + jsonPart(payload);
  const sig = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5", pair.privateKey, Buffer.from(input)
  );
  const token = input + "." + b64u(new Uint8Array(sig));
  const fetchImpl = async () => new Response(JSON.stringify({ keys: [jwk] }), {
    status: 200, headers: { "cache-control": "public, max-age=300" }
  });
  return { token, fetchImpl };
}

test("accepts a correctly signed token for the configured Firebase project", async () => {
  resetFirebaseJwksCacheForTests();
  const f = await fixture();
  const result = await verifyFirebaseIdToken(f.token, { projectId, fetchImpl:f.fetchImpl, now });
  assert.equal(result.uid, "firebase-uid-1");
  assert.equal(result.projectId, projectId);
});

test("rejects wrong audience, issuer, expiry and future issue time", async () => {
  for (const payload of [
    { aud:"another-project" },
    { iss:"https://securetoken.google.com/another-project" },
    { exp:Math.floor(now/1000)-100 },
    { iat:Math.floor(now/1000)+300 }
  ]) {
    resetFirebaseJwksCacheForTests();
    const f = await fixture(payload);
    await assert.rejects(
      verifyFirebaseIdToken(f.token, { projectId, fetchImpl:f.fetchImpl, now })
    );
  }
});

test("rejects missing or future authentication time", async () => {
  for (const payload of [
    { auth_time: undefined },
    { auth_time: Math.floor(now / 1000) + 300 },
    { auth_time: Math.floor(now / 1000) + 20, iat: Math.floor(now / 1000) - 10 }
  ]) {
    resetFirebaseJwksCacheForTests();
    const f = await fixture(payload);
    await assert.rejects(
      verifyFirebaseIdToken(f.token, { projectId, fetchImpl:f.fetchImpl, now })
    );
  }
});

test("rejects malformed and tampered tokens", async () => {
  resetFirebaseJwksCacheForTests();
  await assert.rejects(verifyFirebaseIdToken("a.b.c", { projectId, now }));
  const f = await fixture();
  const tampered = f.token.slice(0, -2) + "AA";
  await assert.rejects(
    verifyFirebaseIdToken(tampered, { projectId, fetchImpl:f.fetchImpl, now })
  );
});

test("rejects an unavailable signing-key endpoint", async () => {
  resetFirebaseJwksCacheForTests();
  const f = await fixture();
  await assert.rejects(verifyFirebaseIdToken(f.token, {
    projectId, now, fetchImpl:async () => new Response("", {status:503})
  }), /signing keys unavailable/);
});
