import { ALLOWED_ROLES } from "./credentials.js";
import { verifyFirebaseIdToken } from "./firebase-id-token.js";

/**
 * Verify Firebase's signed ID token, then re-check account status and
 * authVersion against the fresh account repository on every protected request.
 */
export function createSessionAuthenticator({
  repository,
  projectId = "public-service-11054",
  fetchImpl = fetch,
  now = () => Date.now(),
  verifyToken = verifyFirebaseIdToken
}) {
  if (!repository || typeof repository.findSessionAccountByUid !== "function") {
    throw new Error("Session account repository is required");
  }
  if (typeof verifyToken !== "function") {
    throw new Error("Firebase ID token verifier is required");
  }

  return async function authenticate(token) {
    const verified = await verifyToken(token, {
      projectId, fetchImpl, now: now()
    });
    if (!verified || typeof verified.uid !== "string" ||
        !verified.uid || !verified.claims || typeof verified.claims !== "object") {
      throw new Error("Invalid verified Firebase session");
    }
    const account = await repository.findSessionAccountByUid(verified.uid);
    if (!account || account.active !== true ||
        account.firebaseUid !== verified.uid ||
        !Number.isSafeInteger(Number(account.authVersion)) ||
        Number(account.authVersion) < 1 ||
        !Array.isArray(account.roles)) {
      throw new Error("Account session is no longer valid");
    }

    const claims = verified.claims;
    const role = claims.role;
    const roles = claims.roles;
    const accountRoles = account.roles;
    const validRoleList = Array.isArray(roles) &&
      roles.length > 0 &&
      roles.every(value => typeof value === "string" && ALLOWED_ROLES.includes(value)) &&
      new Set(roles).size === roles.length;
    const validAccountRoles = accountRoles.length > 0 &&
      accountRoles.every(value => typeof value === "string" && ALLOWED_ROLES.includes(value)) &&
      new Set(accountRoles).size === accountRoles.length;
    const sameRoleSet = validRoleList && validAccountRoles &&
      roles.length === accountRoles.length &&
      roles.every(value => accountRoles.includes(value));
    if (!ALLOWED_ROLES.includes(role) || !sameRoleSet ||
        !roles.includes(role) || !accountRoles.includes(role) ||
        claims.pcAuthVersion !== Number(account.authVersion) ||
        claims.accountId !== account.accountId ||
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
