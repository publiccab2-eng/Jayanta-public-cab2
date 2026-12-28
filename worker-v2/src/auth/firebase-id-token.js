const GOOGLE_SECURETOKEN_JWKS =
  "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
const encoder = new TextEncoder();
let cachedKeys = null;
let cacheUntil = 0;

function decodeBase64Url(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value)) {
    throw new Error("Malformed JWT encoding");
  }
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - base64.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, c => c.charCodeAt(0));
}

function decodeJsonPart(value) {
  return JSON.parse(new TextDecoder().decode(decodeBase64Url(value)));
}

function parseMaxAge(header) {
  const match = typeof header === "string" && header.match(/(?:^|,)\s*max-age=(\d+)/i);
  return match ? Math.min(Number(match[1]), 3600) : 300;
}

async function loadJwks(fetchImpl, now) {
  if (cachedKeys && now < cacheUntil) return cachedKeys;
  const response = await fetchImpl(GOOGLE_SECURETOKEN_JWKS, {
    method: "GET",
    headers: { Accept: "application/json" }
  });
  if (!response.ok) throw new Error("Firebase signing keys unavailable");
  const body = await response.json();
  if (!body || !Array.isArray(body.keys) || body.keys.length === 0) {
    throw new Error("Invalid Firebase signing keys");
  }
  cachedKeys = body.keys;
  cacheUntil = now + parseMaxAge(response.headers?.get?.("cache-control")) * 1000;
  return cachedKeys;
}

/**
 * Verify a Firebase ID token cryptographically and validate its Firebase
 * project claims. Never accept decoded-but-unsigned JWT data.
 */
export async function verifyFirebaseIdToken(token, {
  projectId = "public-service-11054",
  fetchImpl = fetch,
  now = Date.now(),
  clockSkewSeconds = 60
} = {}) {
  if (typeof token !== "string" || token.length > 16384) {
    throw new Error("Invalid Firebase ID token");
  }
  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("Invalid Firebase ID token");

  let header, payload, signature;
  try {
    header = decodeJsonPart(parts[0]);
    payload = decodeJsonPart(parts[1]);
    signature = decodeBase64Url(parts[2]);
  } catch {
    throw new Error("Invalid Firebase ID token");
  }

  if (header.alg !== "RS256" || typeof header.kid !== "string" ||
      !header.kid || payload.iss !==
        `https://securetoken.google.com/${projectId}` ||
      payload.aud !== projectId || typeof payload.sub !== "string" ||
      payload.sub.length < 1 || payload.sub.length > 128) {
    throw new Error("Invalid Firebase ID token claims");
  }

  const nowSeconds = Math.floor(now / 1000);
  if (!Number.isInteger(payload.exp) || payload.exp <= nowSeconds - clockSkewSeconds ||
      !Number.isInteger(payload.iat) || payload.iat > nowSeconds + clockSkewSeconds ||
      payload.iat < nowSeconds - 3600 - clockSkewSeconds ||
      !Number.isInteger(payload.auth_time) ||
      payload.auth_time > nowSeconds + clockSkewSeconds ||
      payload.auth_time > payload.iat + clockSkewSeconds) {
    throw new Error("Expired or invalid Firebase ID token");
  }

  const keys = await loadJwks(fetchImpl, now);
  const jwk = keys.find(key => key.kid === header.kid && key.kty === "RSA" &&
    key.use === "sig" && (!key.alg || key.alg === "RS256"));
  if (!jwk) throw new Error("Unknown Firebase signing key");

  const publicKey = await crypto.subtle.importKey(
    "jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false, ["verify"]
  );
  const signingInput = encoder.encode(parts[0] + "." + parts[1]);
  const valid = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5", publicKey, signature, signingInput
  );
  if (!valid) throw new Error("Invalid Firebase ID token signature");

  return Object.freeze({
    uid: payload.sub,
    projectId,
    issuedAt: payload.iat,
    expiresAt: payload.exp,
    authTime: payload.auth_time ?? null,
    claims: payload
  });
}

/** Test-only cache reset; not used by production request handling. */
export function resetFirebaseJwksCacheForTests() {
  cachedKeys = null;
  cacheUntil = 0;
}
