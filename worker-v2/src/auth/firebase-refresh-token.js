/**
 * Exchange a Firebase refresh token using the Secure Token API.
 * The caller must validate the returned ID token against current Public Cab
 * account state before returning any session data to the client.
 */
export async function exchangeFirebaseRefreshToken(refreshToken, webApiKey, fetchImpl = fetch) {
  if (typeof refreshToken !== "string" || refreshToken.length < 20 ||
      refreshToken.length > 8192 || !/^[A-Za-z0-9._~-]+$/.test(refreshToken) ||
      typeof webApiKey !== "string" || webApiKey.length < 10) {
    throw new Error("Firebase refresh is not configured");
  }
  const endpoint = "https://securetoken.googleapis.com/v1/token?key=" +
    encodeURIComponent(webApiKey);
  const response = await fetchImpl(endpoint, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: refreshToken
    }).toString()
  });
  const data = await response.json().catch(() => ({}));
  const expiresIn = typeof data.expires_in === "string" && /^\\d+$/.test(data.expires_in)
    ? Number(data.expires_in) : data.expires_in;
  if (!response.ok ||
      typeof data.id_token !== "string" || data.id_token.length < 20 ||
      typeof data.refresh_token !== "string" || data.refresh_token.length < 20 ||
      typeof data.user_id !== "string" || data.user_id.length < 1 ||
      data.user_id.length > 128 ||
      !Number.isSafeInteger(expiresIn) || expiresIn < 1 || expiresIn > 86400) {
    throw new Error("Firebase refresh exchange failed");
  }
  return {
    idToken: data.id_token,
    refreshToken: data.refresh_token,
    uid: data.user_id,
    expiresIn
  };
}
