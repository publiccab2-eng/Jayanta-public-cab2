import { createPushSubscriptionRecord } from "./push-subscription.js";

const ROUTE = "/api/push/subscriptions";
const MAX_BODY_BYTES = 12 * 1024;

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff"
    }
  });
}

async function readJson(request) {
  const contentType = request.headers.get("content-type") || "";
  if (!/^application\/json(?:\s*;|$)/i.test(contentType)) {
    const error = new Error("Content-Type must be application/json.");
    error.status = 415;
    throw error;
  }
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    const error = new Error("Request body is too large.");
    error.status = 413;
    throw error;
  }
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES) {
    const error = new Error("Request body is too large.");
    error.status = 413;
    throw error;
  }
  try {
    return JSON.parse(text);
  } catch {
    const error = new Error("Request body must be valid JSON.");
    error.status = 400;
    throw error;
  }
}

function routeError(error) {
  const status = Number.isInteger(error?.status) && error.status >= 400 && error.status <= 599
    ? error.status : 400;
  return json({ error: status === 403 ? "Access denied." : "Push subscription request failed." }, status);
}

/**
 * HTTP boundary for device subscriptions. The caller must supply the existing
 * verified authorization middleware and a privileged Firebase RTDB store.
 * Request JSON never supplies UID, role, record paths or permissions.
 */
export function createPushSubscriptionHandler({ authorizeRequest, store, now = () => Date.now() }) {
  if (typeof authorizeRequest !== "function" || !store ||
      typeof store.upsert !== "function" || typeof store.deactivate !== "function" ||
      typeof store.listActive !== "function" || typeof now !== "function") {
    throw new TypeError("Trusted authorization, RTDB subscription store and clock are required.");
  }

  return async function handlePushSubscription(request) {
    const url = new URL(request.url);
    if (url.pathname !== ROUTE) return json({ error: "Not found." }, 404);
    if (!["GET", "POST", "DELETE"].includes(request.method)) {
      return json({ error: "Method not allowed." }, 405);
    }

    try {
      const permission = request.method === "GET"
        ? "push.subscription.read"
        : request.method === "POST"
          ? "push.subscription.write"
          : "push.subscription.delete";
      const identity = await authorizeRequest({
        authorization: request.headers.get("authorization"),
        permission
      });

      if (request.method === "GET") {
        const subscriptions = await store.listActive(identity);
        return json({ subscriptions });
      }

      const body = await readJson(request);
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        return json({ error: "Invalid request." }, 400);
      }

      if (request.method === "POST") {
        const record = createPushSubscriptionRecord({
          subscription: body.subscription,
          identity,
          now: now()
        });
        const result = await store.upsert(identity, record);
        return json({ subscriptionId: result.subscriptionId, active: true }, 201);
      }

      if (typeof body.endpoint !== "string" || !body.endpoint) {
        return json({ error: "Invalid request." }, 400);
      }
      const result = await store.deactivate(identity, body.endpoint);
      return json({ deactivated: result.deactivated === true });
    } catch (error) {
      return routeError(error);
    }
  };
}

export const PUSH_SUBSCRIPTION_ROUTE = ROUTE;
