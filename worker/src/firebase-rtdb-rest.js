const MAX_TRANSACTION_ATTEMPTS = 6;
const PATH_PATTERN = /^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/;

function validatePath(path) {
  if (typeof path !== "string" || path.length > 768 || !PATH_PATTERN.test(path)) {
    throw new TypeError("Firebase RTDB path is invalid.");
  }
  return path;
}

function validateDatabaseUrl(value) {
  let url;
  try { url = new URL(value); } catch { throw new TypeError("A valid Firebase RTDB database URL is required."); }
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash ||
      !url.hostname.endsWith(".firebasedatabase.app") && !url.hostname.endsWith(".firebaseio.com")) {
    throw new TypeError("Firebase RTDB must use the configured HTTPS database host.");
  }
  return url.href.replace(/\/$/, "");
}

function validateAccessToken(token) {
  if (typeof token !== "string" || token.length < 20 || token.length > 8192 ||
      /[\s\u0000-\u001f\u007f]/.test(token)) {
    throw new TypeError("A trusted Firebase access token is required.");
  }
  return token;
}

function makeUrl(databaseUrl, path) {
  return databaseUrl + "/" + validatePath(path).split("/").map(encodeURIComponent).join("/") + ".json";
}

async function readResponseJson(response) {
  const text = await response.text();
  if (!text) return null;
  try { return JSON.parse(text); } catch { throw new Error("Firebase RTDB returned an invalid response."); }
}

/**
 * Server-only Firebase RTDB REST transport. Access tokens must be supplied
 * by a trusted server-side service-account token provider. Never expose this
 * adapter, token provider or token to browser code.
 *
 * Conditional ETag PUTs provide atomic compare-and-swap transactions for
 * individual subscription records. No Firebase schema or credentials are
 * created here.
 */
export function createFirebaseRtdbRestAdapter({
  databaseUrl,
  getAccessToken,
  fetchImpl = fetch,
  maxTransactionAttempts = MAX_TRANSACTION_ATTEMPTS
}) {
  const root = validateDatabaseUrl(databaseUrl);
  if (typeof getAccessToken !== "function" || typeof fetchImpl !== "function" ||
      !Number.isInteger(maxTransactionAttempts) || maxTransactionAttempts < 1 ||
      maxTransactionAttempts > 12) {
    throw new TypeError("Trusted Firebase token provider and fetch implementation are required.");
  }

  async function request(path, options = {}) {
    const safeUrl = makeUrl(root, path);
    const token = validateAccessToken(await getAccessToken());
    const headers = new Headers(options.headers || {});
    headers.set("Authorization", "Bearer " + token);
    headers.set("Accept", "application/json");
    let response;
    try {
      response = await fetchImpl(safeUrl, {
        method: options.method || "GET",
        headers,
        ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
        redirect: "error",
        cache: "no-store"
      });
    } catch {
      throw new Error("Firebase RTDB request failed.");
    }
    return response;
  }

  return Object.freeze({
    async readRecord(path) {
      const response = await request(path, { headers: { "X-Firebase-ETag": "true" } });
      if (!response.ok) throw new Error("Firebase RTDB read was rejected.");
      return readResponseJson(response);
    },

    async transactionRecord(path, updater) {
      validatePath(path);
      if (typeof updater !== "function") throw new TypeError("A transaction updater is required.");
      for (let attempt = 0; attempt < maxTransactionAttempts; attempt += 1) {
        const read = await request(path, { headers: { "X-Firebase-ETag": "true" } });
        if (!read.ok) throw new Error("Firebase RTDB transaction read was rejected.");
        const etag = read.headers.get("etag");
        if (!etag) throw new Error("Firebase RTDB did not return a transaction ETag.");
        const current = await readResponseJson(read);
        const next = updater(current);
        if (next === undefined) return Object.freeze({ committed: false, snapshot: current });

        const write = await request(path, {
          method: "PUT",
          headers: { "if-match": etag, "content-type": "application/json" },
          body: next
        });
        if (write.status === 412) continue;
        if (!write.ok) throw new Error("Firebase RTDB transaction write was rejected.");
        return Object.freeze({ committed: true, snapshot: await readResponseJson(write) });
      }
      throw new Error("Firebase RTDB transaction could not commit after bounded retries.");
    }
  });
}

export const FIREBASE_RTDB_TRANSACTION_MAX_ATTEMPTS = MAX_TRANSACTION_ATTEMPTS;
