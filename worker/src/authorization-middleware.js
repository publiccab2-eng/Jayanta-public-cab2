const ALLOWED_ROLES = new Set([
  "customer",
  "driver",
  "serviceprovider",
  "worker",
  "partner",
  "manager",
  "admin"
]);

function deny(message = "Access denied.") {
  const error = new Error(message);
  error.name = "AuthorizationError";
  error.status = 403;
  return error;
}

function readBearerToken(header) {
  if (typeof header !== "string") throw deny("Authentication is required.");
  const match = header.match(/^Bearer ([A-Za-z0-9._~-]+)$/i);
  if (!match) throw deny("A valid bearer token is required.");
  return match[1];
}

function validId(value) {
  return typeof value === "string" && value.length > 0 && value.length <= 128 &&
    ![...value].some(character => {
      const code = character.charCodeAt(0);
      return code <= 31 || code === 127;
    });
}

/**
 * Create a deny-by-default authorization boundary for Worker route handlers.
 *
 * resolveAccount(uid) MUST read the authoritative account mapping from the
 * trusted server-side data source and return only:
 * { uid, role, recordId, status, permissions? }. It must reject ambiguous
 * phone/account mappings and must never accept a role or record ID from a
 * request body, query string, or browser storage.
 *
 * authorizePermission(context) MUST apply the server-managed role/section/
 * action policy. It receives the trusted resource owner and ownership state.
 * Route permission and allowCrossOwner MUST be fixed by server route code,
 * never copied from client input. No RTDB schema or permission catalogue is
 * invented here.
 */
export function createAuthorizationMiddleware({ verifyIdToken, resolveAccount, authorizePermission }) {
  if (typeof verifyIdToken !== "function" || typeof resolveAccount !== "function" ||
      typeof authorizePermission !== "function") {
    throw new TypeError("Trusted token verification, account resolution and permission policy are required.");
  }

  return async function authorizeRequest({ authorization, permission, resourceOwnerUid = null,
    allowCrossOwner = false }) {
    if (!validId(permission)) throw deny("A server-defined permission is required.");
    if (resourceOwnerUid !== null && !validId(resourceOwnerUid)) throw deny("Resource ownership is invalid.");
    if (typeof allowCrossOwner !== "boolean") throw deny("Cross-owner access policy is invalid.");

    const token = readBearerToken(authorization);
    let identity;
    try {
      identity = await verifyIdToken(token);
    } catch {
      throw deny("Authentication token is invalid or expired.");
    }
    if (!identity || !validId(identity.uid)) throw deny("Verified identity is invalid.");

    let account;
    try {
      account = await resolveAccount(identity.uid);
    } catch {
      throw deny("Authoritative account mapping is unavailable.");
    }
    if (!account || account.uid !== identity.uid || !validId(account.recordId) ||
        !ALLOWED_ROLES.has(account.role) || account.status !== "active") {
      throw deny("Account mapping, role or status is not authorized.");
    }

    const isOwner = resourceOwnerUid === null || resourceOwnerUid === identity.uid;
    if (!isOwner && !allowCrossOwner) {
      throw deny("This account does not own the requested resource.");
    }

    let permitted = false;
    try {
      permitted = await authorizePermission({
        role: account.role,
        recordId: account.recordId,
        permission,
        account,
        resourceOwnerUid,
        isOwner,
        allowCrossOwner
      });
    } catch {
      throw deny("Permission policy could not be evaluated.");
    }
    if (permitted !== true) throw deny();

    // Return only the minimum trusted identity context. The authoritative
    // account object may contain private profile or credential metadata and
    // must remain inside the authorization boundary.
    return Object.freeze({
      uid: identity.uid,
      role: account.role,
      recordId: account.recordId,
      permission
    });
  };
}

export const AUTHORIZATION_ROLES = Object.freeze([...ALLOWED_ROLES]);
