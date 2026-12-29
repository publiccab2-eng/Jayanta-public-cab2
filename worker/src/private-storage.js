const ALLOWED_CONTENT_TYPES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp"
]);
const MAX_FILE_BYTES = 10 * 1024 * 1024;
const BUCKET = "private-documents";

function assertEnv(env) {
  if (!env || typeof env.SUPABASE_URL !== "string" || typeof env.SUPABASE_SERVICE_ROLE_KEY !== "string") {
    throw new TypeError("Private Storage server bindings are not configured.");
  }
  const base = env.SUPABASE_URL.replace(/\/$/, "");
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(base)) {
    throw new TypeError("SUPABASE_URL must be the approved HTTPS Supabase project URL.");
  }
  if (!env.SUPABASE_SERVICE_ROLE_KEY.trim()) throw new TypeError("Supabase server credential is empty.");
  return { base, key: env.SUPABASE_SERVICE_ROLE_KEY };
}

function detectContentType(bytes) {
  const b = new Uint8Array(bytes);
  const starts = (...values) => values.every((value, index) => b[index] === value);
  if (starts(0x25, 0x50, 0x44, 0x46, 0x2d)) return "application/pdf";
  if (starts(0xff, 0xd8, 0xff)) return "image/jpeg";
  if (starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (b.length >= 12 && starts(0x52, 0x49, 0x46, 0x46) &&
      b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "image/webp";
  return null;
}

function safeObjectPath(value) {
  if (typeof value !== "string" || !value || value.length > 512 ||
      value.startsWith("/") || value.includes("\\") ||
      value.split("/").some(part => !part || part === "." || part === "..") ||
      /[\u0000-\u001f\u007f]/.test(value)) {
    throw new TypeError("Authorization returned an invalid private object path.");
  }
  return value;
}

function encodeObjectPath(path) {
  return path.split("/").map(encodeURIComponent).join("/");
}

async function authorize(authorizeFileAccess, action, actor, recordRef, details) {
  if (typeof authorizeFileAccess !== "function") {
    throw new TypeError("A server-side file authorization function is required.");
  }
  const decision = await authorizeFileAccess({ action, actor, recordRef, ...details });
  if (!decision || decision.allowed !== true) {
    const error = new Error("Private file access denied.");
    error.status = 403;
    throw error;
  }
  return safeObjectPath(decision.objectPath);
}

async function storageRequest(base, key, path, init = {}) {
  const response = await fetch(base + "/storage/v1" + path, {
    ...init,
    headers: {
      apikey: key,
      Authorization: "Bearer " + key,
      ...(init.headers || {})
    }
  });
  if (!response.ok) {
    const error = new Error("Private Storage request failed with status " + response.status + ".");
    error.status = response.status;
    throw error;
  }
  if (response.status === 204) return null;
  return response.json();
}

/**
 * These functions are server-only adapters, not HTTP handlers. The caller must
 * supply an authorization function that resolves ownership and object paths
 * from trusted Firebase records. Never pass a browser-provided object path.
 */
export async function uploadPrivateObject({ env, actor, recordRef, file, contentType, authorizeFileAccess }) {
  const { base, key } = assertEnv(env);
  if (!(file instanceof ArrayBuffer) && !ArrayBuffer.isView(file)) {
    throw new TypeError("File bytes must be an ArrayBuffer or typed array.");
  }
  const bytes = file instanceof ArrayBuffer ? file : file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
  if (bytes.byteLength < 1 || bytes.byteLength > MAX_FILE_BYTES) {
    throw new RangeError("Private files must be between 1 byte and 10 MiB.");
  }
  if (!ALLOWED_CONTENT_TYPES.has(contentType)) throw new TypeError("File type is not allowed.");
  if (detectContentType(bytes) !== contentType) {
    throw new TypeError("File content does not match the declared PDF/JPEG/PNG/WebP type.");
  }
  const objectPath = await authorize(authorizeFileAccess, "upload", actor, recordRef, {
    contentType, size: bytes.byteLength
  });
  await storageRequest(base, key, "/object/" + BUCKET + "/" + encodeObjectPath(objectPath), {
    method: "POST",
    headers: { "Content-Type": contentType, "x-upsert": "false" },
    body: bytes
  });
  return { bucket: BUCKET, objectPath };
}

export async function createPrivateDownloadUrl({ env, actor, recordRef, expiresInSeconds = 60, authorizeFileAccess }) {
  const { base, key } = assertEnv(env);
  if (!Number.isInteger(expiresInSeconds) || expiresInSeconds < 30 || expiresInSeconds > 300) {
    throw new RangeError("Signed download URLs must expire within 30 to 300 seconds.");
  }
  const objectPath = await authorize(authorizeFileAccess, "download", actor, recordRef, {});
  const result = await storageRequest(base, key, "/object/sign/" + BUCKET + "/" + encodeObjectPath(objectPath), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ expiresIn: expiresInSeconds })
  });
  const signedPath = result?.signedURL || result?.signedUrl;
  if (typeof signedPath !== "string" || !signedPath) throw new Error("Supabase did not return a signed download URL.");
  const url = new URL(signedPath, base);
  if (url.origin !== new URL(base).origin ||
      !(url.pathname.startsWith("/object/sign/") || url.pathname.startsWith("/storage/v1/object/sign/"))) {
    throw new Error("Supabase returned an unexpected signed URL.");
  }
  return { url: url.toString(), expiresInSeconds };
}

export async function deletePrivateObject({ env, actor, recordRef, authorizeFileAccess }) {
  const { base, key } = assertEnv(env);
  const objectPath = await authorize(authorizeFileAccess, "delete", actor, recordRef, {});
  await storageRequest(base, key, "/object/" + BUCKET, {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prefixes: [objectPath] })
  });
  return { deleted: true, bucket: BUCKET, objectPath };
}
