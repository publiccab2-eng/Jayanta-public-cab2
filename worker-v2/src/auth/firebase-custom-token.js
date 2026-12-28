/**
 * Firebase custom-token signing for the isolated Public Cab API v2 Worker.
 * Service-account material is read only from the Worker secret binding.
 * This module does not resolve accounts or grant roles; callers must pass
 * claims produced by an authorized account resolver.
 */
const encoder = new TextEncoder();
export const FIREBASE_CUSTOM_TOKEN_AUDIENCE =
  "https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit";

function base64url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function pemToDer(pem) {
  if (typeof pem !== "string" ||
      !pem.includes("-----BEGIN PRIVATE KEY-----") ||
      !pem.includes("-----END PRIVATE KEY-----")) {
    throw new Error("Invalid service-account private key");
  }
  const body = pem
    .replace(/-----BEGIN PRIVATE KEY-----/g, "")
    .replace(/-----END PRIVATE KEY-----/g, "")
    .replace(/\s+/g, "");
  const binary = atob(body);
  return Uint8Array.from(binary, c => c.charCodeAt(0));
}

function safeClaims(claims) {
  if (!claims || typeof claims !== "object" || Array.isArray(claims)) {
    throw new Error("Invalid custom claims");
  }
  const serialized = JSON.stringify(claims);
  if (encoder.encode(serialized).byteLength > 900) {
    throw new Error("Custom claims exceed Firebase limit");
  }
  return claims;
}

export async function signFirebaseCustomToken({
  uid, claims, serviceAccount, nowSeconds = Math.floor(Date.now() / 1000)
}) {
  if (typeof uid !== "string" || uid.length < 1 || uid.length > 128) {
    throw new Error("Invalid Firebase UID");
  }
  if (!serviceAccount ||
      typeof serviceAccount.client_email !== "string" ||
      !serviceAccount.client_email.endsWith(".iam.gserviceaccount.com") ||
      typeof serviceAccount.private_key !== "string" ||
      typeof serviceAccount.project_id !== "string") {
    throw new Error("Firebase service account is not configured correctly");
  }
  if (!Number.isInteger(nowSeconds) || nowSeconds < 1) {
    throw new Error("Invalid token clock");
  }

  const header = { alg: "RS256", typ: "JWT" };
  const payload = {
    iss: serviceAccount.client_email,
    sub: serviceAccount.client_email,
    aud: FIREBASE_CUSTOM_TOKEN_AUDIENCE,
    iat: nowSeconds,
    exp: nowSeconds + 3600,
    uid,
    claims: safeClaims(claims)
  };
  const unsigned = base64url(encoder.encode(JSON.stringify(header))) + "." +
    base64url(encoder.encode(JSON.stringify(payload)));

  const key = await crypto.subtle.importKey(
    "pkcs8", pemToDer(serviceAccount.private_key),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false, ["sign"]
  );
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5", key, encoder.encode(unsigned)
  );
  return unsigned + "." + base64url(new Uint8Array(signature));
}

export async function exchangeFirebaseCustomToken(customToken, webApiKey, fetchImpl = fetch) {
  if (typeof customToken !== "string" || !customToken ||
      typeof webApiKey !== "string" || webApiKey.length < 10) {
    throw new Error("Firebase token exchange is not configured");
  }
  const endpoint = "https://identitytoolkit.googleapis.com/v1/accounts:signInWithCustomToken?key=" +
    encodeURIComponent(webApiKey);
  const response = await fetchImpl(endpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ token: customToken, returnSecureToken: true })
  });
  const data = await response.json().catch(() => ({}));
  const expiresIn = typeof data.expiresIn === "string" && /^\\d+$/.test(data.expiresIn)
    ? Number(data.expiresIn)
    : data.expiresIn;
  if (!response.ok ||
      typeof data.idToken !== "string" || data.idToken.length < 20 ||
      typeof data.refreshToken !== "string" || data.refreshToken.length < 20 ||
      !Number.isSafeInteger(expiresIn) || expiresIn < 1 || expiresIn > 86400 ||
      (data.localId !== undefined &&
        (typeof data.localId !== "string" || data.localId.length < 1 || data.localId.length > 128))) {
    throw new Error("Firebase session exchange failed");
  }
  return {
    idToken: data.idToken,
    refreshToken: data.refreshToken,
    expiresIn,
    uid: typeof data.localId === "string" ? data.localId : null
  };
}
