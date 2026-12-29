const BASE64URL = /^[A-Za-z0-9_-]+$/;
const AUTH_SECRET_BYTES = 16;
const SALT_BYTES = 16;
const PUBLIC_KEY_BYTES = 65;
const NONCE_BYTES = 12;
const CEK_BYTES = 16;
const GCM_TAG_BYTES = 16;
const DEFAULT_RECORD_SIZE = 4096;
const MAX_RECORD_SIZE = 4096;

function invalid(message) {
  const error = new Error(message);
  error.name = "WebPushEncryptionError";
  error.status = 400;
  return error;
}

function decodeBase64Url(value, label) {
  if (typeof value !== "string" || !BASE64URL.test(value)) throw invalid(label + " is invalid.");
  if (value.length % 4 === 1) throw invalid(label + " has an invalid length.");
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  let binary;
  try { binary = atob(padded); } catch { throw invalid(label + " is invalid."); }
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}

function encodeBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").split("+").join("-").split("/").join("_");
}

function concat(...parts) {
  const size = parts.reduce((total, part) => total + part.length, 0);
  const output = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.length;
  }
  return output;
}

function uint32(value) {
  return new Uint8Array([(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255]);
}

async function hkdfExtract(salt, ikm) {
  const key = await crypto.subtle.importKey(
    "raw", salt, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, ikm));
}

async function hkdfExpand(prk, info, length) {
  if (!Number.isInteger(length) || length < 1 || length > 32) {
    throw invalid("HKDF output length is invalid.");
  }
  const key = await crypto.subtle.importKey(
    "raw", prk, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  const block = new Uint8Array(await crypto.subtle.sign(
    "HMAC", key, concat(info, new Uint8Array([1]))
  ));
  return block.slice(0, length);
}

function validateRecordSize(recordSize) {
  if (!Number.isInteger(recordSize) || recordSize < 18 || recordSize > MAX_RECORD_SIZE) {
    throw invalid("Web Push record size is invalid.");
  }
}

async function deriveEcdhSecret(receiverPublicBytes) {
  let receiverKey;
  try {
    receiverKey = await crypto.subtle.importKey(
      "raw", receiverPublicBytes,
      { name: "ECDH", namedCurve: "P-256" }, false, []
    );
  } catch {
    throw invalid("Push recipient public key is invalid.");
  }
  const ephemeral = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]
  );
  const shared = new Uint8Array(await crypto.subtle.deriveBits(
    { name: "ECDH", public: receiverKey }, ephemeral.privateKey, 256
  ));
  const ephemeralPublic = new Uint8Array(await crypto.subtle.exportKey("raw", ephemeral.publicKey));
  return { shared, ephemeralPublic };
}

/**
 * Encrypts one Web Push payload using RFC 8291 aes128gcm content encoding.
 * Returns bytes for the HTTP request body and the corresponding content headers.
 * This function does not send a request or persist subscription material.
 */
export async function encryptWebPushPayload({
  payload,
  p256dh,
  auth,
  recordSize = DEFAULT_RECORD_SIZE,
  randomBytes = length => crypto.getRandomValues(new Uint8Array(length))
}) {
  if (typeof payload !== "string") throw invalid("Web Push payload must be a string.");
  validateRecordSize(recordSize);
  const plaintext = new TextEncoder().encode(payload);
  // A single aes128gcm record has one delimiter byte and a 16-byte GCM tag.
  if (plaintext.length + 1 + GCM_TAG_BYTES > recordSize) {
    throw invalid("Web Push payload exceeds the single-record size limit.");
  }
  const receiverPublic = decodeBase64Url(p256dh, "Push recipient public key");
  const authSecret = decodeBase64Url(auth, "Push authentication secret");
  if (receiverPublic.length !== PUBLIC_KEY_BYTES || receiverPublic[0] !== 4 ||
      authSecret.length !== AUTH_SECRET_BYTES) {
    throw invalid("Push encryption key lengths are invalid.");
  }

  const { shared, ephemeralPublic } = await deriveEcdhSecret(receiverPublic);
  const keyInfo = concat(
    new TextEncoder().encode("WebPush: info"),
    new Uint8Array([0]),
    receiverPublic,
    ephemeralPublic
  );
  const authPrk = await hkdfExtract(authSecret, shared);
  const ikm = await hkdfExpand(authPrk, keyInfo, 32);
  const salt = randomBytes(SALT_BYTES);
  if (!(salt instanceof Uint8Array) || salt.length !== SALT_BYTES) {
    throw invalid("Web Push random salt generation failed.");
  }
  const prk = await hkdfExtract(salt, ikm);
  const cek = await hkdfExpand(prk, concat(new TextEncoder().encode("Content-Encoding: aes128gcm"), new Uint8Array([0])), CEK_BYTES);
  const nonce = await hkdfExpand(prk, concat(new TextEncoder().encode("Content-Encoding: nonce"), new Uint8Array([0])), NONCE_BYTES);
  const contentKey = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const recordPlaintext = concat(plaintext, new Uint8Array([2]));
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: nonce, tagLength: 128 }, contentKey, recordPlaintext
  ));
  const header = concat(
    salt,
    uint32(recordSize),
    new Uint8Array([ephemeralPublic.length]),
    ephemeralPublic
  );
  const body = concat(header, ciphertext);
  return Object.freeze({
    body,
    headers: Object.freeze({
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
    }),
    salt: encodeBase64Url(salt),
    recordSize
  });
}

export const WEB_PUSH_DEFAULT_RECORD_SIZE = DEFAULT_RECORD_SIZE;
