const ROLES = new Set(["customer", "driver", "serviceprovider", "worker", "partner", "manager", "admin"]);
const KEY_PATTERN = /^[A-Za-z0-9_-]{20,256}$/;
const MAX_ENDPOINT_LENGTH = 2048;

function invalid(message) {
  const error = new Error(message);
  error.name = "PushSubscriptionValidationError";
  error.status = 400;
  return error;
}

function isPublicHost(hostname) {
  const host = hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) return false;
  if (/^(\d{1,3}\.){3}\d{1,3}$/.test(host)) {
    const octets = host.split(".").map(Number);
    if (octets.some(value => value > 255)) return false;
    return !(octets[0] === 10 || octets[0] === 127 || octets[0] === 0 ||
      (octets[0] === 169 && octets[1] === 254) ||
      (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) ||
      (octets[0] === 192 && octets[1] === 168));
  }
  if (host.includes(":")) return false;
  return host.includes(".");
}

/**
 * Build a per-device subscription record from a browser PushSubscription and
 * a verified server-side identity. Never accept UID or role from request JSON.
 * Persistence, ownership checks and endpoint hashing belong to the trusted
 * server adapter; this function intentionally performs no database writes.
 */
export function createPushSubscriptionRecord({ subscription, identity, now = Date.now() }) {
  if (!identity || typeof identity.uid !== "string" || !identity.uid ||
      !ROLES.has(identity.role)) throw invalid("A verified account identity is required.");
  if (!subscription || typeof subscription !== "object" || Array.isArray(subscription)) {
    throw invalid("A valid push subscription is required.");
  }
  if (typeof subscription.endpoint !== "string" ||
      subscription.endpoint.length > MAX_ENDPOINT_LENGTH) throw invalid("Push endpoint is invalid.");
  let endpoint;
  try {
    endpoint = new URL(subscription.endpoint);
  } catch {
    throw invalid("Push endpoint is invalid.");
  }
  if (endpoint.protocol !== "https:" || !isPublicHost(endpoint.hostname) ||
      endpoint.username || endpoint.password || endpoint.hash) {
    throw invalid("Push endpoint must be a public HTTPS endpoint.");
  }
  const keys = subscription.keys;
  if (!keys || typeof keys !== "object" ||
      typeof keys.p256dh !== "string" || !KEY_PATTERN.test(keys.p256dh) ||
      typeof keys.auth !== "string" || !KEY_PATTERN.test(keys.auth)) {
    throw invalid("Push encryption keys are invalid.");
  }
  if (!Number.isFinite(now) || now < 0) throw invalid("Subscription timestamp is invalid.");

  return Object.freeze({
    uid: identity.uid,
    role: identity.role,
    endpoint: endpoint.toString(),
    keys: Object.freeze({ p256dh: keys.p256dh, auth: keys.auth }),
    createdAt: now,
    updatedAt: now,
    active: true
  });
}

export const PUSH_SUBSCRIPTION_ROLES = Object.freeze([...ROLES]);
