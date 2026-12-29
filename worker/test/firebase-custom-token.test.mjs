import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, verify } from "node:crypto";
import {
  FIREBASE_CUSTOM_TOKEN_AUDIENCE,
  mintFirebaseCustomToken
} from "../src/firebase-custom-token.js";

const serviceAccountEmail = "public-cab-test@public-service-11054.iam.gserviceaccount.com";
const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  publicExponent: 0x10001
});
const privateKeyPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();

function decodePart(part) {
  return JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
}

test("mints an RS256 Firebase custom token with the expected identity and role claims", async () => {
  const nowSeconds = 1_800_000_000;
  const token = await mintFirebaseCustomToken({
    uid: "synthetic-driver-001",
    claims: { role: "driver", roles: ["driver"], pcAuthVersion: 3 },
    serviceAccountEmail,
    privateKeyPem,
    nowSeconds
  });

  const parts = token.split(".");
  assert.equal(parts.length, 3);
  const header = decodePart(parts[0]);
  const payload = decodePart(parts[1]);

  assert.deepEqual(header, { alg: "RS256", typ: "JWT" });
  assert.equal(payload.uid, "synthetic-driver-001");
  assert.equal(payload.iss, serviceAccountEmail);
  assert.equal(payload.sub, serviceAccountEmail);
  assert.equal(payload.aud, FIREBASE_CUSTOM_TOKEN_AUDIENCE);
  assert.equal(payload.iat, nowSeconds);
  assert.equal(payload.exp, nowSeconds + 3600);
  assert.deepEqual(payload.claims, {
    role: "driver",
    roles: ["driver"],
    pcAuthVersion: 3
  });

  const signingInput = parts.slice(0, 2).join(".");
  assert.equal(
    verify("RSA-SHA256", Buffer.from(signingInput), publicKey, Buffer.from(parts[2], "base64url")),
    true
  );
});

test("accepts service-account PEM secrets stored with escaped newline characters", async () => {
  const token = await mintFirebaseCustomToken({
    uid: "synthetic-customer-001",
    claims: { role: "customer" },
    serviceAccountEmail,
    privateKeyPem: privateKeyPem.replace(/\n/g, "\\n"),
    nowSeconds: 1_800_000_000
  });
  assert.equal(token.split(".").length, 3);
});

test("rejects invalid UIDs, service-account emails, and token timestamps", async () => {
  const base = { uid: "synthetic-user", serviceAccountEmail, privateKeyPem, nowSeconds: 1_800_000_000 };
  await assert.rejects(mintFirebaseCustomToken({ ...base, uid: "" }), TypeError);
  await assert.rejects(mintFirebaseCustomToken({ ...base, uid: "x".repeat(129) }), TypeError);
  await assert.rejects(mintFirebaseCustomToken({ ...base, serviceAccountEmail: "user@example.com" }), TypeError);
  await assert.rejects(mintFirebaseCustomToken({ ...base, nowSeconds: 1.5 }), TypeError);
});

test("rejects malformed private keys and reserved Firebase custom claims", async () => {
  const base = { uid: "synthetic-user", serviceAccountEmail, privateKeyPem, nowSeconds: 1_800_000_000 };
  await assert.rejects(mintFirebaseCustomToken({ ...base, privateKeyPem: "not-a-private-key" }), TypeError);
  await assert.rejects(mintFirebaseCustomToken({ ...base, claims: { uid: "forged" } }), TypeError);
  await assert.rejects(mintFirebaseCustomToken({ ...base, claims: ["driver"] }), TypeError);
});

test("does not accept caller-controlled credential material as a custom claim", async () => {
  const base = { uid: "synthetic-user", serviceAccountEmail, privateKeyPem, nowSeconds: 1_800_000_000 };
  await assert.rejects(mintFirebaseCustomToken({ ...base, claims: { "firebase": { sign_in_provider: "custom" } } }), TypeError);
});

test("rejects custom claims larger than Firebase's 1000-byte limit", async () => {
  const base = { uid: "synthetic-user", serviceAccountEmail, privateKeyPem, nowSeconds: 1_800_000_000 };
  await assert.rejects(
    mintFirebaseCustomToken({ ...base, claims: { role: "driver", oversized: "x".repeat(1000) } }),
    /1000 bytes/
  );
});
