const encoder = new TextEncoder();

export const FIREBASE_CUSTOM_TOKEN_AUDIENCE =
  "https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit";

const RESERVED_CLAIMS = new Set([
  "acr", "amr", "at_hash", "aud", "auth_time", "azp", "cnf", "c_hash",
  "exp", "firebase", "iat", "iss", "jti", "nbf", "nonce", "sub", "uid", "user_id"
]);

function base64UrlEncode(bytes) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function decodePkcs8PrivateKey(pem) {
  if (typeof pem !== "string") throw new TypeError("A PKCS#8 private key is required.");
  const normalized = pem.replace(/\\n/g, "\n");
  const match = normalized.match(/-----BEGIN PRIVATE KEY-----([\s\S]+?)-----END PRIVATE KEY-----/);
  if (!match) throw new TypeError("The signing key must be a PKCS#8 PEM private key.");
  const encoded = match[1].replace(/\s/g, "");
  if (!encoded || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) {
    throw new TypeError("The PKCS#8 private key is malformed.");
  }
  const binary = atob(encoded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function validateClaims(claims) {
  if (claims === undefined) return {};
  if (!claims || typeof claims !== "object" || Array.isArray(claims)) {
    throw new TypeError("Custom claims must be a plain object.");
  }
  const prototype = Object.getPrototypeOf(claims);
  if (prototype !== Object.prototype && prototype !== null) {
    throw new TypeError("Custom claims must be a plain object.");
  }
  for (const key of Object.keys(claims)) {
    if (RESERVED_CLAIMS.has(key)) throw new TypeError("Custom claims contain a reserved Firebase claim.");
  }
  let serialized;
  try {
    serialized = JSON.stringify(claims);
  } catch {
    throw new TypeError("Custom claims must contain JSON-safe values.");
  }
  if (typeof serialized !== "string" || encoder.encode(serialized).byteLength > 1000) {
    throw new TypeError("Firebase custom claims must not exceed 1000 bytes.");
  }
  return JSON.parse(serialized);
}

/**
 * Mint a Firebase Authentication custom token in a trusted server runtime.
 * The private key must come from a Worker secret binding, never request data.
 * This function deliberately does not read credentials or database records.
 */
export async function mintFirebaseCustomToken({
  uid,
  claims,
  serviceAccountEmail,
  privateKeyPem,
  nowSeconds = Math.floor(Date.now() / 1000)
}) {
  if (typeof uid !== "string" || uid.length < 1 || uid.length > 128 || /[\u0000-\u001f\u007f]/.test(uid)) {
    throw new TypeError("A valid Firebase UID is required.");
  }
  if (
    typeof serviceAccountEmail !== "string" ||
    !/^[^\s@]+@[^\s@]+\.iam\.gserviceaccount\.com$/.test(serviceAccountEmail)
  ) {
    throw new TypeError("A valid Google service-account email is required.");
  }
  if (!Number.isSafeInteger(nowSeconds) || nowSeconds < 1) {
    throw new TypeError("A valid token issue time is required.");
  }

  const safeClaims = validateClaims(claims);
  const header = { alg: "RS256", typ: "JWT" };
  const payload = {
    iss: serviceAccountEmail,
    sub: serviceAccountEmail,
    aud: FIREBASE_CUSTOM_TOKEN_AUDIENCE,
    iat: nowSeconds,
    exp: nowSeconds + 3600,
    uid,
    claims: safeClaims
  };
  const signingInput =
    base64UrlEncode(encoder.encode(JSON.stringify(header))) + "." +
    base64UrlEncode(encoder.encode(JSON.stringify(payload)));

  const key = await crypto.subtle.importKey(
    "pkcs8",
    decodePkcs8PrivateKey(privateKeyPem),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const signature = await crypto.subtle.sign(
    { name: "RSASSA-PKCS1-v1_5" },
    key,
    encoder.encode(signingInput)
  );
  return signingInput + "." + base64UrlEncode(new Uint8Array(signature));
}
