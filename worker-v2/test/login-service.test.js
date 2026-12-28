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
