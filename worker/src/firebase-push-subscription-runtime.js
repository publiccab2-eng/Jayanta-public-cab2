import { createFirebaseRtdbRestAdapter } from "./firebase-rtdb-rest.js";
import { createFirebaseRtdbPushSubscriptionStore } from "./firebase-rtdb-push-subscription-store.js";
import { createSecurePushSubscriptionHandler } from "./secure-push-subscription-handler.js";
import { authorizeOwnPushSubscription } from "./push-subscription-permission-policy.js";

/**
 * Compose the Firebase RTDB transport, UID-scoped subscription store,
 * Firebase ID-token verifier, authoritative account resolver and fixed
 * self-device permission policy.
 *
 * The caller must provide a trusted server-only Firebase access-token
 * provider and authoritative account resolver. This module does not perform
 * deployment or production configuration changes.
 */
export function createFirebaseBackedPushSubscriptionHandler({
  databaseUrl,
  getAccessToken,
  resolveAccount,
  fetchImpl = fetch,
  verifyIdToken,
  now = () => Date.now()
}) {
  const rtdb = createFirebaseRtdbRestAdapter({ databaseUrl, getAccessToken, fetchImpl });
  const store = createFirebaseRtdbPushSubscriptionStore({
    readRecord: path => rtdb.readRecord(path),
    transactionRecord: (path, updater) => rtdb.transactionRecord(path, updater)
  });
  return createSecurePushSubscriptionHandler({
    resolveAccount,
    authorizePermission: authorizeOwnPushSubscription,
    store,
    ...(verifyIdToken ? { verifyIdToken } : {}),
    now
  });
}
