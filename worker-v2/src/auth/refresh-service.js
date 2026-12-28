import { exchangeFirebaseRefreshToken } from "./firebase-refresh-token.js";

const encoder = new TextEncoder();
async function digestKey(value) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Refreshes Firebase credentials, rate-limits attempts using hashed identifiers,
 * then revalidates the new ID token against current isolated account state.
 */
export function createRefreshService({ authenticate, rateLimiter, env, fetchImpl = fetch }) {
  if (typeof authenticate !== "function" ||
      !rateLimiter || typeof rateLimiter.consume !== "function") {
    throw new Error("Refresh service dependencies are incomplete");
  }
  return async function refresh(refreshToken, ip = "") {
    if (typeof refreshToken !== "string" || refreshToken.length < 20 ||
        refreshToken.length > 8192) {
      throw new Error("Invalid refresh request");
    }
    const [refreshHash, ipHash] = await Promise.all([
      digestKey(refreshToken),
      digestKey(String(ip).slice(0, 128))
    ]);
    if (!await rateLimiter.consume({ phoneHash: refreshHash, ipHash })) {
      throw new Error("Too many refresh attempts");
    }
    const exchanged = await exchangeFirebaseRefreshToken(
      refreshToken, env?.FIREBASE_WEB_API_KEY, fetchImpl
    );
    const principal = await authenticate(exchanged.idToken);
    if (!principal || principal.uid !== exchanged.uid) {
      throw new Error("Firebase refresh identity mismatch");
    }
    return {
      idToken: exchanged.idToken,
      refreshToken: exchanged.refreshToken,
      expiresIn: exchanged.expiresIn,
      role: principal.role,
      accountId: principal.accountId
    };
  };
}
