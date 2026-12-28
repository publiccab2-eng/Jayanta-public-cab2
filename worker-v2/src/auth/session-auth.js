import { ALLOWED_ROLES } from "./credentials.js";
import { verifyFirebaseIdToken } from "./firebase-id-token.js";

/**
 * Verify Firebase's signed ID token, then re-check account status and
 * authVersion against the fresh account repository on every protected request.
 * This makes disabled/deleted accounts and incremented authVersion fail closed.
 */
export function createSessionAuthenticator({
  repository,
  projectId = "public-service-11054",
  fetchImpl = fetch,
  now = () => Date.now()
}) {
  if (!repository || typeof repository.findSessionAccountByUid !== "function") {
    throw new Error("Session account repository is required");
  }

  return async function authenticate(token) {
    const verified = await verifyFirebaseIdToken(token, {
      projectId, fetchImpl, now: now()
    });
    const account = await repository.findSessionAccountByUid(verified.uid);
    if (!account || account.active !== true ||
        account.firebaseUid !== verified.uid ||
        !Number.isSafeInteger(Number(account.authVersion)) ||
        Number(account.authVersion) < 1) {
      throw new Error("Account session is no longer valid");
    }

    const claims = verified.claims;
    const role = claims.role;
    const roles = Array.isArray(claims.roles) ? claims.roles : [];
    if (!ALLOWED_ROLES.includes(role) || !roles.includes(role) ||
        !account.roles.includes(role) ||
        claims.pcAuthVersion !== Number(account.authVersion) ||
        claims.accountId !== account.accountId ||
        claims.accountPath !== account.accountPath ||
        claims.panel !== role) {
      throw new Error("Account session authorization mismatch");
    }

    return Object.freeze({
      uid: verified.uid,
      accountId: account.accountId,
      accountPath: account.accountPath,
      role,
      roles: Object.freeze([...account.roles]),
      authVersion: Number(account.authVersion)
    });
  };
}
