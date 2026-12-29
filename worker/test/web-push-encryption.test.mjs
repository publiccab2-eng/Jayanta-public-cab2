import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { encryptWebPushPayload, WEB_PUSH_DEFAULT_RECORD_SIZE } from "../src/web-push-encryption.js";

if (!globalThis.crypto?.subtle) Object.defineProperty(globalThis, "crypto", { value: webcrypto, configurable: true });

function b64url(bytes) {
  return Buffer.from(bytes).toString("base64url");
}

async function hmac(keyBytes, data) {
  const key = await crypto.subtle.importKey(
    "raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, data));
}

async function extract(salt, ikm) {
  return hmac(salt, ikm);
}

async function expand(prk, info, length) {
  return (await hmac(prk, new Uint8Array([...info, 1]))).slice(0, length);
}

async function receiverFixture() {
  const pair = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]
  );
  const publicBytes = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  return { privateKey: pair.privateKey, p256dh: b64url(publicBytes) };
}

test("encrypts an RFC 8291 aes128gcm record that the receiver can decrypt", async () => {
  const receiver = await receiverFixture();
  const auth = crypto.getRandomValues(new Uint8Array(16));
  const payload = JSON.stringify({ title: "Public Cab", body: "Test notice" });
  const result = await encryptWebPushPayload({
    payload,
    p256dh: receiver.p256dh,
    auth: b64url(auth),
    randomBytes: length => new Uint8Array(length).fill(7)
  });

  assert.equal(result.headers["Content-Encoding"], "aes128gcm");
  assert.equal(result.headers["Content-Type"], "application/octet-stream");
  assert.equal(result.recordSize, WEB_PUSH_DEFAULT_RECORD_SIZE);

  const body = result.body;
  const salt = body.slice(0, 16);
  const recordSize = new DataView(body.buffer, body.byteOffset + 16, 4).getUint32(0);
  const keyLength = body[20];
  const senderPublic = body.slice(21, 21 + keyLength);
  const ciphertext = body.slice(21 + keyLength);
  assert.equal(keyLength, 65);
  assert.equal(recordSize, WEB_PUSH_DEFAULT_RECORD_SIZE);

  const senderKey = await crypto.subtle.importKey(
    "raw", senderPublic, { name: "ECDH", namedCurve: "P-256" }, false, []
  );
  const shared = new Uint8Array(await crypto.subtle.deriveBits(
    { name: "ECDH", public: senderKey }, receiver.privateKey, 256
  ));
  const receiverPublic = Buffer.from(receiver.p256dh, "base64url");
  const keyInfo = new Uint8Array([
    ...new TextEncoder().encode("WebPush: info"), 0,
    ...receiverPublic, ...senderPublic
  ]);
  const authPrk = await extract(auth, shared);
  const ikm = await expand(authPrk, keyInfo, 32);
  const prk = await extract(salt, ikm);
  const cek = await expand(prk, new TextEncoder().encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await expand(prk, new TextEncoder().encode("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["decrypt"]);
  const clear = new Uint8Array(await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: nonce, tagLength: 128 }, key, ciphertext
  ));
  assert.equal(clear[clear.length - 1], 2);
  assert.equal(new TextDecoder().decode(clear.slice(0, -1)), payload);
});

test("rejects malformed recipient keys and oversized payloads", async () => {
  const receiver = await receiverFixture();
  const auth = b64url(crypto.getRandomValues(new Uint8Array(16)));
  const base = { p256dh: receiver.p256dh, auth, payload: "hello" };
  await assert.rejects(encryptWebPushPayload({ ...base, p256dh: "bad!" }), /invalid/i);
  await assert.rejects(encryptWebPushPayload({ ...base, auth: "short" }), /length/i);
  await assert.rejects(encryptWebPushPayload({
    ...base, payload: "x".repeat(4096)
  }), /exceeds/i);
  await assert.rejects(encryptWebPushPayload({
    ...base, recordSize: 5000
  }), /record size/i);
});

test("rejects invalid random salt output", async () => {
  const receiver = await receiverFixture();
  await assert.rejects(encryptWebPushPayload({
    payload: "hello",
    p256dh: receiver.p256dh,
    auth: b64url(crypto.getRandomValues(new Uint8Array(16))),
    randomBytes: () => new Uint8Array(3)
  }), /salt/i);
});
