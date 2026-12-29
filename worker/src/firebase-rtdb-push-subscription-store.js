const ROLE_SET = new Set(["customer", "driver", "serviceprovider", "worker", "partner", "manager", "admin"]);
const UID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

function validateIdentity(identity) {
  if (!identity || typeof identity.uid !== "string" || !UID_PATTERN.test(identity.uid) ||
      !ROLE_SET.has(identity.role)) throw new TypeError("A verified identity is required.");
}

function subscriptionPath(uid, endpointHash) {
  return "pushSubscriptions/" + uid + "/" + endpointHash;
}

async function endpointDigest(endpoint) {
  const bytes = new TextEncoder().encode(endpoint);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Server-only RTDB subscription adapter.
 * readRecord(path) and transactionRecord(path, updater) must use a privileged
 * server transport. The updater must be an atomic RTDB transaction callback.
 * Device keys are never accepted as paths from callers; they are SHA-256
 * digests of the validated endpoint. Every operation is scoped to verified UID.
 */
export function createFirebaseRtdbPushSubscriptionStore({ readRecord, transactionRecord }) {
  if (typeof readRecord !== "function" || typeof transactionRecord !== "function") {
    throw new TypeError("Trusted RTDB read and atomic transaction adapters are required.");
  }

  return {
    async upsert(identity, subscriptionRecord) {
      validateIdentity(identity);
      if (!subscriptionRecord || subscriptionRecord.uid !== identity.uid ||
          subscriptionRecord.role !== identity.role ||
          typeof subscriptionRecord.endpoint !== "string" ||
          !subscriptionRecord.keys || typeof subscriptionRecord.keys.p256dh !== "string" ||
          typeof subscriptionRecord.keys.auth !== "string" || subscriptionRecord.active !== true) {
        throw new TypeError("Subscription does not match the verified account.");
      }
      const digest = await endpointDigest(subscriptionRecord.endpoint);
      const path = subscriptionPath(identity.uid, digest);
      const result = await transactionRecord(path, current => ({
        uid: identity.uid,
        role: identity.role,
        endpoint: subscriptionRecord.endpoint,
        keys: subscriptionRecord.keys,
        createdAt: current && Number.isFinite(current.createdAt) ? current.createdAt : subscriptionRecord.createdAt,
        updatedAt: subscriptionRecord.updatedAt,
        active: true
      }));
      if (!result || result.committed !== true) throw new Error("Push subscription transaction was not committed.");
      return Object.freeze({ subscriptionId: digest, active: true });
    },

    async deactivate(identity, endpoint) {
      validateIdentity(identity);
      if (typeof endpoint !== "string" || !endpoint) throw new TypeError("A subscription endpoint is required.");
      const digest = await endpointDigest(endpoint);
      const path = subscriptionPath(identity.uid, digest);
      const result = await transactionRecord(path, current => {
        if (!current || current.uid !== identity.uid || current.endpoint !== endpoint) return undefined;
        return { ...current, active: false, updatedAt: Date.now() };
      });
      if (!result || result.committed !== true) {
        return Object.freeze({ deactivated: false });
      }
      return Object.freeze({ deactivated: true });
    },

    async listActive(identity) {
      validateIdentity(identity);
      const records = await readRecord("pushSubscriptions/" + identity.uid);
      if (!records || typeof records !== "object" || Array.isArray(records)) return [];
      return Object.entries(records).filter(([id, value]) =>
        /^[a-f0-9]{64}$/.test(id) && value && value.uid === identity.uid &&
        value.role === identity.role && value.active === true &&
        typeof value.endpoint === "string" && value.keys &&
        typeof value.keys.p256dh === "string" && typeof value.keys.auth === "string"
      ).map(([subscriptionId, value]) => Object.freeze({
        subscriptionId,
        endpoint: value.endpoint,
        keys: Object.freeze({ p256dh: value.keys.p256dh, auth: value.keys.auth })
      }));
    }
  };
}
