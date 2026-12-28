import { test } from "node:test";
import assert from "node:assert/strict";
import {
  signFirebaseCustomToken, exchangeFirebaseCustomToken,
  FIREBASE_CUSTOM_TOKEN_AUDIENCE
} from "../src/auth/firebase-custom-token.js";

function decodePart(part) {
  const base64 = part.replace(/-/g, "+").replace(/_/g, "/");
  return JSON.parse(Buffer.from(base64, "base64").toString("utf8"));
}

test("signs a Firebase custom token with bounded claims and correct audience", async () => {
  const pair = await crypto.subtle.generateKey({
    name: "RSASSA-PKCS1-v1_5", modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256"
  }, true, ["sign", "verify"]);
  const privateDer = await crypto.subtle.exportKey("pkcs8", pair.privateKey);
  const privatePem = "-----BEGIN PRIVATE KEY-----\n" +
    Buffer.from(privateDer).toString("base64").match(/.{1,64}/g).join("\n") +
    "\n-----END PRIVATE KEY-----";
  const token = await signFirebaseCustomToken({
    uid: "test-user-1",
    claims: { role: "driver", roles: ["driver"], pcAuthVersion: 1 },
    serviceAccount: {
      project_id: "public-service-11054",
      client_email: "worker@test-project.iam.gserviceaccount.com",
      private_key: privatePem
    },
    nowSeconds: 1900000000
  });
  const [headerPart, payloadPart, signaturePart] = token.split(".");
  const header = decodePart(headerPart);
  const payload = decodePart(payloadPart);
  assert.equal(header.alg, "RS256");
  assert.equal(payload.aud, FIREBASE_CUSTOM_TOKEN_AUDIENCE);
  assert.equal(payload.uid, "test-user-1");
  assert.equal(payload.exp - payload.iat, 3600);
  const valid = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5", pair.publicKey,
    Buffer.from(signaturePart.replace(/-/g, "+").replace(/_/g, "/"), "base64"),
    new TextEncoder().encode(headerPart + "." + payloadPart)
  );
  assert.equal(valid, true);
});

test("rejects invalid identity, service account and oversized claims", async () => {
  const base = {
    uid: "u1", claims: { role: "customer" },
    serviceAccount: {
      project_id: "p",
      client_email: "worker@test.iam.gserviceaccount.com",
      private_key: "bad"
    }
  };
  await assert.rejects(() => signFirebaseCustomToken({ ...base, uid: "" }));
  await assert.rejects(() => signFirebaseCustomToken(base));
  await assert.rejects(() => signFirebaseCustomToken({
    ...base, claims: { huge: "x".repeat(1000) }
  }));
});

test("exchanges token and returns only Firebase session fields", async () => {
  let requestUrl = "";
  const result = await exchangeFirebaseCustomToken("signed.jwt", "AIzaSyTestKey123456", async (url, options) => {
    requestUrl = url;
    assert.equal(options.method, "POST");
    const body = JSON.parse(options.body);
    assert.equal(body.token, "signed.jwt");
    assert.equal(body.returnSecureToken, true);
    return new Response(JSON.stringify({
      idToken: "id-token", refreshToken: "refresh-token",
      expiresIn: "3600", localId: "uid-1"
    }), { status: 200 });
  });
  assert.match(requestUrl, /accounts:signInWithCustomToken/);
  assert.deepEqual(result, {
    idToken: "id-token", refreshToken: "refresh-token",
    expiresIn: 3600, uid: "uid-1"
  });
});

test("does not leak provider response details on failed exchange", async () => {
  await assert.rejects(
    () => exchangeFirebaseCustomToken("signed.jwt", "AIzaSyTestKey123456",
      async () => new Response(JSON.stringify({ error: { message: "SECRET DETAIL" } }), { status: 400 })),
    { message: "Firebase session exchange failed" }
  );
});
