import { exchangeFirebaseRefreshToken } from "./firebase-refresh-token.js";

/**
 * Refreshes Firebase credentials, then revalidates the new ID token against
 * the current isolated account record. Disabled accounts, changed roles and
 * stale authVersion claims therefore cannot renew a session.
 */
export function createRefreshService({ authenticate, env, fetchImpl = fetch }) {
  if (typeof authenticate !== "function") {
    throw new Error("Refresh service requires a session authenticator");
  }
  return async function refresh(refreshToken) {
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
