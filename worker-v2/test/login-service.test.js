import test from "node:test";
import assert from "node:assert/strict";
import { createLoginService } from "../src/auth/login-service.js";

const phone = "+919876543210";
const password = "CabSecurePass123";
const encoder = new TextEncoder();
const b64u = bytes => Buffer.from(bytes).toString("base64url");

async function passwordRecord(value = password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const material = await crypto.subtle.importKey("raw", encoder.encode(value), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name:"PBKDF2", salt, iterations:210000, hash:"SHA-256" }, material, 256);
  return {
    passwordScheme:"pbkdf2-sha256-v1",
    passwordIterations:210000,
    passwordSalt:b64u(salt),
    passwordHash:b64u(new Uint8Array(bits))
  };
}

function makeService({ account = null, permitted = true } = {}) {
  const calls = { lookup:0, consume:0 };
  const login = createLoginService({
    repository:{
      async findLoginAccount(args) {
        calls.lookup++;
        assert.deepEqual(args, { phone, role:"customer" });
        return account;
      }
    },
    rateLimiter:{
      async consume(args) {
        calls.consume++;
        assert.match(args.phoneHash, /^[a-f0-9]{64}$/);
        assert.match(args.ipHash, /^[a-f0-9]{64}$/);
        return permitted;
      }
    },
    env:{ FIREBASE_SERVICE_ACCOUNT_JSON:"{}", FIREBASE_WEB_API_KEY:"test-web-api-key-123" },
    fetchImpl:async () => new Response("{}", {status:503})
  });
  return { login, calls };
}

function accountWith(record) {
  return {
    active:true, phone, role:"customer", roles:["customer"],
    accountId:"acct-customer-1", accountPath:"customers/acct-customer-1",
    firebaseUid:"firebase-customer-1", authVersion:1, ...record
  };
}

test("rejects malformed login input before consuming rate limit", async () => {
  const { login, calls } = makeService();
  await assert.rejects(login({ phone:"bad", password, role:"customer" }));
  assert.equal(calls.consume, 0);
  assert.equal(calls.lookup, 0);
});

test("blocks a rate-limited login before account lookup", async () => {
  const { login, calls } = makeService({ permitted:false });
  await assert.rejects(login({ phone, password, role:"customer" }), /Too many login attempts/);
  assert.equal(calls.consume, 1);
  assert.equal(calls.lookup, 0);
});

test("uses a generic credential failure for a wrong password", async () => {
  const { login, calls } = makeService({ account:accountWith(await passwordRecord()) });
  await assert.rejects(
    login({ phone, password:"WrongPassword123", role:"customer" }),
    /Invalid phone, password or role/
  );
  assert.equal(calls.lookup, 1);
});

test("does not issue a Firebase session when account auth mapping is invalid", async () => {
  const record = await passwordRecord();
  const account = accountWith(record);
  account.authVersion = 0;
  const { login, calls } = makeService({ account });
  await assert.rejects(
    login({ phone, password, role:"customer" }),
    /Account authentication is not configured/
  );
  assert.equal(calls.lookup, 1);
});


test("successful login keeps internal accountPath out of Firebase claims and client response", async () => {
  const record = await passwordRecord();
  const account = accountWith(record);
  const pair = await crypto.subtle.generateKey({
    name: "RSASSA-PKCS1-v1_5", modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256"
  }, true, ["sign", "verify"]);
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
  const pemBody = Buffer.from(pkcs8).toString("base64").match(/.{1,64}/g).join("\n");
  const serviceAccount = {
    project_id: "public-service-11054",
    client_email: "firebase-adminsdk-test@public-service-11054.iam.gserviceaccount.com",
    private_key: "-----BEGIN PRIVATE KEY-----\n" + pemBody +
      "\n-----END PRIVATE KEY-----"
  };
  let customTokenPayload;
  const login = createLoginService({
    repository: { async findLoginAccount() { return account; } },
    rateLimiter: { async consume() { return true; } },
    env: {
      FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify(serviceAccount),
      FIREBASE_WEB_API_KEY: "test-web-api-key-123"
    },
    fetchImpl: async (_url, options) => {
      const customToken = JSON.parse(options.body).token;
      customTokenPayload = JSON.parse(
        Buffer.from(customToken.split(".")[1], "base64url").toString("utf8")
      );
      return new Response(JSON.stringify({
        idToken: "firebase-id-token",
        refreshToken: "firebase-refresh-token",
        expiresIn: "3600",
        localId: account.firebaseUid
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
  });

  const session = await login({ phone, password, role: "customer", ip: "127.0.0.1" });
  assert.equal(customTokenPayload.uid, account.firebaseUid);
  assert.equal(customTokenPayload.claims.accountId, account.accountId);
  assert.equal(Object.hasOwn(customTokenPayload.claims, "accountPath"), false);
  assert.equal(typeof session.customToken, "string");
  assert.equal(session.customToken.split(".").length, 3);
  assert.equal(session.idToken, "firebase-id-token");
  assert.equal(session.refreshToken, "firebase-refresh-token");
  assert.equal(session.accountId, account.accountId);
  assert.equal(Object.hasOwn(session, "accountPath"), false);
  assert.equal(JSON.stringify(session).includes("customers/acct-customer-1"), false);
});


test("rejects malformed account role sets before password verification or token issuance", async () => {
  const record = await passwordRecord();
  for (const roles of [
    [], ["customer", "customer"], ["customer", "unknown"], ["driver"], [1]
  ]) {
    const account = accountWith({ ...record, roles });
    let firebaseCalled = false;
    const login = createLoginService({
      repository: { async findLoginAccount() { return account; } },
      rateLimiter: { async consume() { return true; } },
      env: {
        FIREBASE_SERVICE_ACCOUNT_JSON: "{}",
        FIREBASE_WEB_API_KEY: "test-web-api-key-123"
      },
      fetchImpl: async () => {
        firebaseCalled = true;
        return new Response("{}", { status: 503 });
      }
    });
    await assert.rejects(
      login({ phone, password, role: "customer", ip: "127.0.0.1" }),
      /Invalid phone, password or role/
    );
    assert.equal(firebaseCalled, false);
  }
});
