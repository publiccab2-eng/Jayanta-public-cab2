import test from "node:test";
import assert from "node:assert/strict";
import { handleRequest } from "../src/index.js";

const env = { AUTH_DB: {
  prepare() { throw new Error("DB should not be touched by this request"); }
} };

test("health endpoint is minimal and does not expose configuration", async () => {
  const response = await handleRequest(new Request("https://worker.test/v2/health"), env);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, service: "public-cab-api-v2" });
  assert.equal(response.headers.get("cache-control"), "no-store, max-age=0");
});

test("preflight accepts only the configured website origin", async () => {
  const good = await handleRequest(new Request("https://worker.test/v2/auth/login", {
    method: "OPTIONS", headers: { origin: "https://publiccab.online" }
  }), env);
  assert.equal(good.status, 204);
  assert.equal(good.headers.get("access-control-allow-origin"), "https://publiccab.online");

  const bad = await handleRequest(new Request("https://worker.test/v2/auth/login", {
    method: "OPTIONS", headers: { origin: "https://evil.example" }
  }), env);
  assert.equal(bad.status, 403);
});

test("login rejects wrong content type, malformed body and extra fields", async () => {
  const wrongType = await handleRequest(new Request("https://worker.test/v2/auth/login", {
    method: "POST", body: "{}", headers: { "content-type": "text/plain" }
  }), env);
  assert.equal(wrongType.status, 415);

  const malformed = await handleRequest(new Request("https://worker.test/v2/auth/login", {
    method: "POST", body: "{", headers: { "content-type": "application/json" }
  }), env);
  assert.equal(malformed.status, 400);

  const extra = await handleRequest(new Request("https://worker.test/v2/auth/login", {
    method: "POST", body: JSON.stringify({
      phone: "9876543210", password: "CabSecure123", role: "customer", accountPath: "admin"
    }), headers: { "content-type": "application/json" }
  }), env);
  assert.equal(extra.status, 400);
});

test("login enforces the request-size limit", async () => {
  const response = await handleRequest(new Request("https://worker.test/v2/auth/login", {
    method: "POST", body: JSON.stringify({ phone: "9".repeat(9000), password: "x", role: "customer" }),
    headers: { "content-type": "application/json" }
  }), env);
  assert.equal(response.status, 413);
});

test("session route rejects missing or malformed bearer token", async () => {
  const missing = await handleRequest(new Request("https://worker.test/v2/auth/session"), env);
  assert.equal(missing.status, 401);

  const malformed = await handleRequest(new Request("https://worker.test/v2/auth/session", {
    headers: { authorization: "Bearer short" }
  }), env);
  assert.equal(malformed.status, 401);
});

test("unknown routes do not expose internal details", async () => {
  const response = await handleRequest(new Request("https://worker.test/private"), env);
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: "NOT_FOUND" });
});


test("streaming login body is rejected as soon as it exceeds the byte cap", async () => {
  let cancelled = false;
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(5000));
      controller.enqueue(new Uint8Array(4000));
    },
    cancel() { cancelled = true; }
  });
  const request = new Request("https://worker.test/v2/auth/login", {
    method: "POST",
    body,
    duplex: "half",
    headers: { "content-type": "application/json" }
  });
  const response = await handleRequest(request, env);
  assert.equal(response.status, 413);
  assert.deepEqual(await response.json(), { error: "REQUEST_TOO_LARGE" });
  assert.equal(cancelled, true);
});

test("login rejects invalid UTF-8 instead of accepting replacement characters", async () => {
  const response = await handleRequest(new Request("https://worker.test/v2/auth/login", {
    method: "POST",
    body: new Uint8Array([0x7b, 0xff, 0x7d]),
    headers: { "content-type": "application/json" }
  }), env);
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: "INVALID_REQUEST" });
});


test("refresh route rejects malformed bodies and extra fields", async () => {
  const missing = await handleRequest(new Request("https://worker.test/v2/auth/refresh", {
    method: "POST", body: JSON.stringify({}),
    headers: { "content-type": "application/json" }
  }), env);
  assert.equal(missing.status, 400);
  const extra = await handleRequest(new Request("https://worker.test/v2/auth/refresh", {
    method: "POST", body: JSON.stringify({
      refreshToken: "firebase-refresh-token-0123456789", role: "admin"
    }), headers: { "content-type": "application/json" }
  }), env);
  assert.equal(extra.status, 400);
  const wrongType = await handleRequest(new Request("https://worker.test/v2/auth/refresh", {
    method: "POST", body: JSON.stringify({
      refreshToken: "firebase-refresh-token-0123456789"
    }), headers: { "content-type": "text/plain" }
  }), env);
  assert.equal(wrongType.status, 415);
});

test("readiness route confirms the isolated auth schema without modifying it", async () => {
  const readyEnv = { AUTH_DB: {
    prepare(sql) {
      assert.match(sql, /sqlite_master/);
      assert.match(sql, /auth_accounts/);
      assert.match(sql, /auth_login_limits/);
      return { async all() { return { results: [
        { name: "auth_accounts" }, { name: "auth_login_limits" },
        { name: "auth_role_resource_links" }
      ] }; } };
    }
  } };
  const response = await handleRequest(
    new Request("https://worker.test/v2/ready"), readyEnv
  );
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    ok: true, service: "public-cab-api-v2", authDatabase: "ready"
  });
});

test("readiness route fails closed when binding or required schema is missing", async () => {
  const missingBinding = await handleRequest(
    new Request("https://worker.test/v2/ready"), {}
  );
  assert.equal(missingBinding.status, 503);
  assert.deepEqual(await missingBinding.json(), {
    ok: false, error: "AUTH_BACKEND_NOT_READY"
  });

  const missingTable = await handleRequest(
    new Request("https://worker.test/v2/ready"),
    { AUTH_DB: { prepare() { return { async all() {
      return { results: [{ name: "auth_accounts" }, { name: "auth_login_limits" }] };
    } }; } } }
  );
  assert.equal(missingTable.status, 503);
  assert.deepEqual(await missingTable.json(), {
    ok: false, error: "AUTH_BACKEND_NOT_READY"
  });
});



test("v2 me endpoint rejects requests without a verified bearer token", async () => {
  const missing = await handleRequest(new Request("https://worker.test/v2/me"), env);
  assert.equal(missing.status, 401);
  assert.deepEqual(await missing.json(), { error: "UNAUTHORIZED" });

  const malformed = await handleRequest(new Request("https://worker.test/v2/me", {
    headers: { authorization: "Bearer short" }
  }), env);
  assert.equal(malformed.status, 401);
  assert.deepEqual(await malformed.json(), { error: "UNAUTHORIZED" });
});

test("v2 me endpoint does not accept client-supplied identity fields", async () => {
  const response = await handleRequest(new Request("https://worker.test/v2/me?accountId=attacker&role=admin", {
    headers: { authorization: "Bearer short" }
  }), env);
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "UNAUTHORIZED" });
});

test("recruitment endpoints fail closed when the dedicated database binding is absent", async () => {
  const response = await handleRequest(new Request(
    "https://worker.test/v2/recruitment/applications"
  ), env);
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), {
    error: "RECRUITMENT_BACKEND_NOT_READY"
  });
});

test("recruitment endpoints require a bearer token before accessing business data", async () => {
  const recruitmentEnv = {
    ...env,
    RECRUITMENT_DB: { prepare() { throw new Error("must not query without a token"); } }
  };
  const response = await handleRequest(new Request(
    "https://worker.test/v2/recruitment/applications"
  ), recruitmentEnv);
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "UNAUTHORIZED" });
});

test("recruitment API does not accept an unauthenticated admin listing", async () => {
  const recruitmentEnv = {
    ...env,
    RECRUITMENT_DB: { prepare() { throw new Error("must not query without a token"); } }
  };
  const response = await handleRequest(new Request(
    "https://worker.test/v2/recruitment/admin/applications"
  ), recruitmentEnv);
  assert.equal(response.status, 401);
});
