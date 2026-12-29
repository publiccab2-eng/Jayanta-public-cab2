import { createVapidAuthorization } from "./vapid-authorization.js";
import { encryptWebPushPayload } from "./web-push-encryption.js";

const MAX_PAYLOAD_BYTES = 4000;
const MAX_TTL_SECONDS = 60 * 60 * 24 * 28;
const MAX_TIMEOUT_MS = 10_000;

function senderError(message, status, retryable = false) {
  const error = new Error(message);
  error.name = "WebPushDeliveryError";
  error.status = status;
  error.retryable = retryable;
  return error;
}

function validateEndpoint(endpoint) {
  let url;
  try { url = new URL(endpoint); } catch { throw senderError("Stored push endpoint is invalid.", 400); }
  const host = url.hostname.toLowerCase();
  const privateHost = host === "localhost" || host.endsWith(".localhost") ||
    host.endsWith(".local") || host.includes(":") ||
    /^(\d{1,3}\.){3}\d{1,3}$/.test(host);
  if (url.protocol !== "https:" || privateHost || url.username || url.password || url.hash ||
      url.href.length > 2048) {
    throw senderError("Stored push endpoint is not an allowed public HTTPS endpoint.", 400);
  }
  return url;
}

function validatePayload(payload) {
  if (typeof payload !== "string" || new TextEncoder().encode(payload).length > MAX_PAYLOAD_BYTES) {
    throw senderError("Push payload is invalid or too large.", 400);
  }
}

function safeHeaderValue(value, name, max) {
  if (typeof value !== "string" || value.length < 1 || value.length > max ||
      /[\r\n\u0000-\u001f\u007f]/.test(value)) {
    throw senderError(name + " is invalid.", 400);
  }
  return value;
}

/**
 * Sends one encrypted Web Push message to one previously stored subscription.
 * Caller must pass a subscription returned by the trusted UID-scoped store and
 * a server-authorized notification payload. Never pass browser-supplied URLs.
 */
export function createWebPushSender({
  vapidPublicKey,
  vapidPrivateKey,
  vapidSubject,
  fetchImpl = fetch,
  now = () => Date.now(),
  timeoutMs = 8000
}) {
  if (typeof fetchImpl !== "function" || typeof now !== "function" ||
      !Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > MAX_TIMEOUT_MS) {
    throw new TypeError("Trusted fetch, clock and bounded timeout are required.");
  }
  if (typeof vapidPublicKey !== "string" || typeof vapidPrivateKey !== "string" ||
      typeof vapidSubject !== "string") {
    throw new TypeError("Server-side VAPID configuration is required.");
  }

  return async function send(subscription, payload, options = {}) {
    if (!subscription || typeof subscription !== "object" ||
        typeof subscription.endpoint !== "string" || !subscription.keys) {
      throw senderError("A stored push subscription is required.", 400);
    }
    const endpoint = validateEndpoint(subscription.endpoint);
    validatePayload(payload);
    const ttl = options.ttl ?? 3600;
    if (!Number.isInteger(ttl) || ttl < 0 || ttl > MAX_TTL_SECONDS) {
      throw senderError("Push TTL is invalid.", 400);
    }
    const urgency = options.urgency ?? "normal";
    if (!["very-low", "low", "normal", "high"].includes(urgency)) {
      throw senderError("Push urgency is invalid.", 400);
    }
    const topic = options.topic === undefined ? undefined :
      safeHeaderValue(options.topic, "Push topic", 32);
    if (topic !== undefined && !/^[A-Za-z0-9_-]+$/.test(topic)) {
      throw senderError("Push topic is invalid.", 400);
    }

    const encrypted = await encryptWebPushPayload({
      payload,
      p256dh: subscription.keys.p256dh,
      auth: subscription.keys.auth
    });
    const authorization = await createVapidAuthorization({
      endpoint: endpoint.href,
      publicKey: vapidPublicKey,
      privateKey: vapidPrivateKey,
      subject: vapidSubject,
      now: now()
    });

    const headers = new Headers(encrypted.headers);
    headers.set("Authorization", authorization);
    headers.set("TTL", String(ttl));
    headers.set("Urgency", urgency);
    if (topic !== undefined) headers.set("Topic", topic);

    let response;
    try {
      response = await fetchImpl(endpoint.href, {
        method: "POST",
        headers,
        body: encrypted.body,
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs)
      });
    } catch {
      throw senderError("Push service request failed.", 503, true);
    }

    if (response.status === 404 || response.status === 410) {
      return Object.freeze({ delivered: false, deactivateSubscription: true, status: response.status });
    }
    if (response.status === 429 || response.status >= 500) {
      return Object.freeze({ delivered: false, retryable: true, status: response.status });
    }
    if (!response.ok) {
      return Object.freeze({ delivered: false, retryable: false, status: response.status });
    }
    return Object.freeze({ delivered: true, status: response.status });
  };
}

export const WEB_PUSH_MAX_TTL_SECONDS = MAX_TTL_SECONDS;
