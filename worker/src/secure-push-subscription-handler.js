import { verifyFirebaseIdToken } from "./firebase-id-token.js";
import { createAuthorizationMiddleware } from "./authorization-middleware.js";
import { createPushSubscriptionHandler } from "./push-subscription-routes.js";

/**
 * Compose Firebase ID-token verification, authoritative account resolution,
 * server-owned permission policy, and the UID-scoped subscription API.
 *
 * resolveAccount and authorizePermission MUST be backed by reviewed,
 * server-only Firebase account/mapping data. store MUST use a privileged
 * server-side RTDB transport. This factory deliberately requires these
 * dependencies and does not invent account schema, roles, permissions,
 * credentials, or database URLs.
 */
export function createSecurePushSubscriptionHandler({
  resolveAccount,
  authorizePermission,
  store,
  verifyIdToken = verifyFirebaseIdToken,
  now = () => Date.now()
}) {
  if (typeof resolveAccount !== "function" ||
      typeof authorizePermission !== "function" ||
      typeof verifyIdToken !== "function" ||
      typeof now !== "function" || !store) {
    throw new TypeError("Verified Firebase authentication, authoritative account policy and trusted RTDB store are required.");
  }

  const authorizeRequest = createAuthorizationMiddleware({
    verifyIdToken,
    resolveAccount,
    authorizePermission
  });

  return createPushSubscriptionHandler({ authorizeRequest, store, now });
}
