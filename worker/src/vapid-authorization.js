const BASE64URL = /^[A-Za-z0-9_-]+$/;
const MAX_TOKEN_LIFETIME_SECONDS = 12 * 60 * 60;

function fail(message) {
  const error = new Error(message);
  error.name = "VapidConfigurationError";
  return error;
}

function decodeBase64Url(value, label) {
  if (typeof value !== "string" || !BASE64URL.test(value)) throw fail(label + " is invalid.");
  if (value.length % 4 === 1) throw fail(label + " has an invalid length.");
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  let binary;
  try { binary = atob(padded); } catch { throw fail(label + " is invalid."); }
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}

function encodeBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").split("+").join("-").split("/").join("_");
}

function jsonPart(value) {
  return encodeBase64Url(new TextEncoder().encode(JSON.stringify(value)));
}

function validateSubject(subject) {
  if (typeof subject !== "string" || subject.length > 200 ||
      !(/^(mailto:[^\s@]+@[^\s@]+|https:\/\/[^\s]+)$/.test(subject))) {
    throw fail("VAPID subject must be a valid mailto: or HTTPS contact URI.");
  }
}

function endpointAudience(endpoint) {
  let url;
  try { url = new URL(endpoint); } catch { throw fail("Push endpoint is invalid."); }
  if (url.protocol !== "https:" || url.username || url.password || url.hash) {
    throw fail("Push endpoint must be a public HTTPS URL.");
  }
  return url.origin;
}

/**
 * Creates the VAPID Authorization header for one push service origin.
 * Supply only server-side VAPID key material from a secret binding.
 */
export async function createVapidAuthorization({ endpoint, publicKey, privateKey, subject, now = Date.now() }) {
  validateSubject(subject);
  if (!Number.isFinite(now) || now < 0) throw fail("VAPID clock value is invalid.");
  const publicBytes = decodeBase64Url(publicKey, "VAPID public key");
  const privateBytes = decodeBase64Url(privateKey, "VAPID private key");
  if (publicBytes.length !== 65 || publicBytes[0] !== 4 || privateBytes.length !== 32) {
    throw fail("VAPID key material has an invalid length.");
  }
  const x = encodeBase64Url(publicBytes.slice(1, 33));
  const y = encodeBase64Url(publicBytes.slice(33, 65));
  const d = encodeBase64Url(privateBytes);
  let signingKey;
  try {
    signingKey = await crypto.subtle.importKey("jwk", {
      kty: "EC", crv: "P-256", x, y, d, ext: false, key_ops: ["sign"]
    }, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  } catch {
    throw fail("VAPID public and private keys do not match or are invalid.");
  }

  const issuedAt = Math.floor(now / 1000);
  const audience = endpointAudience(endpoint);
  const header = jsonPart({ typ: "JWT", alg: "ES256" });
  const payload = jsonPart({
    aud: audience,
    exp: issuedAt + MAX_TOKEN_LIFETIME_SECONDS,
    sub: subject
  });
  const signingInput = header + "." + payload;
  let signature;
  try {
    signature = new Uint8Array(await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      signingKey,
      new TextEncoder().encode(signingInput)
    ));
  } catch {
    throw fail("VAPID token signing failed.");
  }
  if (signature.length !== 64) throw fail("VAPID signature format is unsupported.");
  let verificationKey;
  try {
    verificationKey = await crypto.subtle.importKey("jwk", {
      kty: "EC", crv: "P-256", x, y, ext: true, key_ops: ["verify"]
    }, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    const matches = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      verificationKey,
      signature,
      new TextEncoder().encode(signingInput)
    );
    if (!matches) throw fail("VAPID public and private keys do not match.");
  } catch (error) {
    if (error?.name === "VapidConfigurationError") throw error;
    throw fail("VAPID public and private keys do not match.");
  }
  return "vapid t=" + signingInput + "." + encodeBase64Url(signature) + ", k=" + publicKey;
}

export const VAPID_MAX_TOKEN_LIFETIME_SECONDS = MAX_TOKEN_LIFETIME_SECONDS;
