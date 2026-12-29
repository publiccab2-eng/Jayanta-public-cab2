const PROJECT_ID = "public-service-11054";
const ISSUER = "https://securetoken.google.com/" + PROJECT_ID;
const JWKS_URL = "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
const encoder = new TextEncoder();
let cachedKeys = null;
let cacheExpiresAt = 0;
let pendingKeyFetch = null;

function decodeBase64Url(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value)) throw new TypeError("Malformed JWT encoding.");
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normalized + "=".repeat((4 - normalized.length % 4) % 4));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
function decodeJsonPart(value) {
  const parsed = JSON.parse(new TextDecoder().decode(decodeBase64Url(value)));
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new TypeError("Malformed JWT JSON.");
  return parsed;
}
function parseMaxAge(header) {
  const match = typeof header === "string" && header.match(/(?:^|,)\s*max-age=(\d+)/i);
  return match ? Math.min(Number(match[1]), 3600) : 300;
}
async function getSigningKeys(fetchImpl, nowMs) {
  if (cachedKeys && nowMs < cacheExpiresAt) return cachedKeys;
  if (!pendingKeyFetch) {
    pendingKeyFetch = (async () => {
      const response = await fetchImpl(JWKS_URL, { headers: { Accept: "application/json" } });
      if (!response.ok) throw new Error("Firebase signing-key endpoint returned " + response.status + ".");
      const body = await response.json();
      if (!body || !Array.isArray(body.keys) || body.keys.length === 0) throw new Error("Firebase signing-key response is invalid.");
      const keys = new Map();
      for (const jwk of body.keys) {
        if (jwk?.kty !== "RSA" || typeof jwk.kid !== "string" || (jwk.alg && jwk.alg !== "RS256")) continue;
        keys.set(jwk.kid, await crypto.subtle.importKey("jwk", jwk,
          { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]));
      }
      if (!keys.size) throw new Error("No usable Firebase signing keys were returned.");
      cachedKeys = keys;
      cacheExpiresAt = nowMs + parseMaxAge(response.headers?.get?.("cache-control")) * 1000;
      return keys;
    })();
  }
  try { return await pendingKeyFetch; } finally { pendingKeyFetch = null; }
}

/** Verify a Firebase ID token using Google's published Secure Token JWK set. */
export async function verifyFirebaseIdToken(token, {
  projectId = PROJECT_ID, fetchImpl = fetch,
  nowSeconds = Math.floor(Date.now() / 1000), clockSkewSeconds = 60
} = {}) {
  if (projectId !== PROJECT_ID) throw new TypeError("Unexpected Firebase project.");
  if (typeof token !== "string" || token.length > 12000) throw new TypeError("A valid Firebase ID token is required.");
  if (!Number.isSafeInteger(nowSeconds) || nowSeconds < 1) throw new TypeError("Invalid verification clock.");
  if (!Number.isInteger(clockSkewSeconds) || clockSkewSeconds < 0 || clockSkewSeconds > 120) throw new TypeError("Invalid clock-skew allowance.");
  const parts = token.split(".");
  if (parts.length !== 3) throw new TypeError("Malformed Firebase ID token.");
  const header = decodeJsonPart(parts[0]);
  const payload = decodeJsonPart(parts[1]);
  if (header.alg !== "RS256" || typeof header.kid !== "string" || (header.typ && header.typ !== "JWT")) throw new TypeError("Unsupported Firebase ID token header.");
  if (payload.aud !== projectId || payload.iss !== ISSUER) throw new TypeError("Firebase ID token issuer or audience mismatch.");
  if (typeof payload.sub !== "string" || !payload.sub || payload.sub.length > 128) throw new TypeError("Firebase ID token subject is invalid.");
  if (payload.user_id !== undefined && payload.user_id !== payload.sub) throw new TypeError("Firebase ID token UID mismatch.");
  for (const name of ["iat", "exp", "auth_time"]) {
    if (!Number.isSafeInteger(payload[name]) || payload[name] < 0) throw new TypeError("Firebase ID token time claims are invalid.");
  }
  if (payload.iat > nowSeconds + clockSkewSeconds || payload.auth_time > nowSeconds + clockSkewSeconds ||
      payload.exp <= nowSeconds - clockSkewSeconds || payload.exp <= payload.iat ||
      nowSeconds - payload.iat > 3600 + clockSkewSeconds) throw new TypeError("Firebase ID token is expired or has invalid time claims.");
  if (payload.firebase?.sign_in_provider !== undefined && typeof payload.firebase.sign_in_provider !== "string") throw new TypeError("Firebase ID token provider claim is invalid.");
  let keys = await getSigningKeys(fetchImpl, Date.now());
  let key = keys.get(header.kid);
  if (!key) {
    cachedKeys = null; cacheExpiresAt = 0;
    keys = await getSigningKeys(fetchImpl, Date.now());
    key = keys.get(header.kid);
  }
  if (!key) throw new TypeError("Firebase ID token signing key is unknown.");
  const valid = await crypto.subtle.verify({ name: "RSASSA-PKCS1-v1_5" }, key,
    decodeBase64Url(parts[2]), encoder.encode(parts[0] + "." + parts[1]));
  if (!valid) throw new TypeError("Firebase ID token signature is invalid.");
  return Object.freeze({
    uid: payload.sub, issuer: payload.iss, audience: payload.aud,
    issuedAt: payload.iat, expiresAt: payload.exp, authTime: payload.auth_time,
    signInProvider: payload.firebase?.sign_in_provider ?? null,
    claims: Object.freeze({ ...payload })
  });
}
export function clearFirebaseSigningKeyCacheForTests() {
  cachedKeys = null; cacheExpiresAt = 0; pendingKeyFetch = null;
}
