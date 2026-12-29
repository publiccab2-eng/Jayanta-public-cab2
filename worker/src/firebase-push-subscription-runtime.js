import { createFirebaseRtdbRestAdapter } from "./firebase-rtdb-rest.js";
import { createFirebaseRtdbPushSubscriptionStore } from "./firebase-rtdb-push-subscription-store.js";
import { createSecurePushSubscriptionHandler } from "./secure-push-subscription-handler.js";

/**
 * Compose the Firebase RTDB REST transport, UID-scoped subscription store,
 * Firebase ID-token verifier and role/permission authorization boundary.
 *
 * The caller must provide a trusted server-only Firebase access-token
 * provider, authoritative account resolver and reviewed permission policy.
 * This module performs no deployment or production configuration changes.
 */
export function createFirebaseBackedPushSubscriptionHandler({
  databaseUrl,
  getAccessToken,
  resolveAccount,
  authorizePermission,
  fetchImpl = fetch,
  verifyIdToken,
  now = () => Date.now()
}) {
  const rtdb = createFirebaseRtdbRestAdapter({
    databaseUrl,
    getAccessToken,
    fetchImpl
  });
  const store = createFirebaseRtdbPushSubscriptionStore({
    readRecord: path => rtdb.readRecord(path),
    transactionRecord: (path, updater) => rtdb.transactionRecord(path, updater)
  });
  return createSecurePushSubscriptionHandler({
    resolveAccount,
    authorizePermission,
    store,
    ...(verifyIdToken ? { verifyIdToken } : {}),
    now
  });
}
