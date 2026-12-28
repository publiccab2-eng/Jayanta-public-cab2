import test from "node:test";
import assert from "node:assert/strict";
import { exchangeFirebaseRefreshToken } from "../src/auth/firebase-refresh-token.js";
import { createRefreshService } from "../src/auth/refresh-service.js";

const oldToken = "firebase-refresh-token-0123456789";
const newToken = "firebase-refresh-token-9876543210";
const response = (body, status = 200) => new Response(JSON.stringify(body), { status });

test("exchanges refresh token and accepts rotated token with numeric expiry", async () => {
  let url, options;
  const result = await exchangeFirebaseRefreshToken(oldToken, "test-web-api-key-123",
    async (u, o) => { url = u; options = o; return response({
      id_token: "firebase-id-token-0123456789",
      refresh_token: newToken,
      user_id: "firebase-user-1",
      expires_in: "3600"
    }); });
  assert.match(url, /^https:\/\/securetoken\.googleapis\.com\/v1\/token\?key=/);
  assert.equal(options.method, "POST");
  assert.match(options.headers["content-type"], /application\/x-www-form-urlencoded/);
  assert.match(options.body, /grant_type=refresh_token/);
  assert.match(options.body, /refresh_token=/);
  assert.equal(result.refreshToken, newToken);
  assert.equal(result.expiresIn, 3600);
});

test("rejects malformed or failed Firebase refresh responses", async () => {
  const invalid = [
    [{ id_token: "short", refresh_token: newToken, user_id: "u", expires_in: "3600" }, 200],
    [{ id_token: "firebase-id-token-0123456789", refresh_token: "short", user_id: "u", expires_in: "3600" }, 200],
    [{ id_token: "firebase-id-token-0123456789", refresh_token: newToken, user_id: "", expires_in: "3600" }, 200],
    [{ id_token: "firebase-id-token-0123456789", refresh_token: newToken, user_id: "u", expires_in: "999999" }, 200],
    [{ error: { message: "INVALID_REFRESH_TOKEN" } }, 400]
  ];
  for (const [body, status] of invalid) {
    await assert.rejects(exchangeFirebaseRefreshToken(oldToken, "test-web-api-key-123",
      async () => response(body, status)));
  }
});

test("rejects malformed input before contacting Firebase", async () => {
  let called = false;
  await assert.rejects(exchangeFirebaseRefreshToken("bad", "test-web-api-key-123",
    async () => { called = true; return response({}); }));
  assert.equal(called, false);
});

test("revalidates refreshed ID token against current Public Cab account", async () => {
  let checked;
  const refresh = createRefreshService({
    env: { FIREBASE_WEB_API_KEY: "test-web-api-key-123" },
    rateLimiter: { async consume(args) { assert.match(args.phoneHash, /^[a-f0-9]{64}$/); assert.match(args.ipHash, /^[a-f0-9]{64}$/); return true; } },
    authenticate: async token => {
      checked = token;
      return { uid: "firebase-user-1", role: "customer", accountId: "acct-1" };
    },
    fetchImpl: async () => response({
      id_token: "firebase-id-token-0123456789",
      refresh_token: newToken,
      user_id: "firebase-user-1",
      expires_in: "3600"
    })
  });
  const session = await refresh(oldToken);
  assert.equal(checked, "firebase-id-token-0123456789");
  assert.deepEqual(session, {
    idToken: "firebase-id-token-0123456789",
    refreshToken: newToken,
    expiresIn: 3600,
    role: "customer",
    accountId: "acct-1"
  });
});

test("rejects a refreshed token when current account authentication fails or UID changes", async () => {
  for (const authenticate of [
    async () => { throw new Error("disabled or stale account"); },
    async () => ({ uid: "different-user", role: "customer", accountId: "acct-1" })
  ]) {
    const refresh = createRefreshService({
      env: { FIREBASE_WEB_API_KEY: "test-web-api-key-123" },
      rateLimiter: { async consume() { return true; } },
      authenticate,
      fetchImpl: async () => response({
        id_token: "firebase-id-token-0123456789",
        refresh_token: newToken,
        user_id: "firebase-user-1",
        expires_in: "3600"
      })
    });
    await assert.rejects(refresh(oldToken));
  }
});


test("blocks refresh before contacting Firebase when rate limited", async () => {
  let firebaseCalled = false;
  const refresh = createRefreshService({
    env: { FIREBASE_WEB_API_KEY: "test-web-api-key-123" },
    rateLimiter: { async consume(args) {
      assert.match(args.phoneHash, /^[a-f0-9]{64}$/);
      assert.match(args.ipHash, /^[a-f0-9]{64}$/);
      return false;
    } },
    authenticate: async () => { throw new Error("must not authenticate"); },
    fetchImpl: async () => { firebaseCalled = true; return response({}); }
  });
  await assert.rejects(refresh(oldToken, "127.0.0.1"), /Too many refresh attempts/);
  assert.equal(firebaseCalled, false);
});
