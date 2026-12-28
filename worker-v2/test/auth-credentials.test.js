import { test } from "node:test";
import assert from "node:assert/strict";
import {
  normalizePhone, validPassword, verifyPassword, validateResolvedAccount
} from "../src/auth/credentials.js";

test("normalizes Indian mobile numbers without accepting malformed input", () => {
  assert.equal(normalizePhone("9876543210"), "+919876543210");
  assert.equal(normalizePhone("+91 98765-43210"), "+919876543210");
  assert.equal(normalizePhone("12345"), null);
  assert.equal(normalizePhone(null), null);
});

test("enforces password length and composition", () => {
  assert.equal(validPassword("CabSecure2026"), true);
  assert.equal(validPassword("short1A"), false);
  assert.equal(validPassword("abcdefghijk"), false);
  assert.equal(validPassword("12345678901"), false);
});

test("fails closed for unsupported or malformed password records", async () => {
  assert.equal(await verifyPassword("CabSecure2026", null), false);
  assert.equal(await verifyPassword("CabSecure2026", {
    passwordScheme: "unknown", passwordSalt: "abc", passwordHash: "abc",
    passwordIterations: 310000
  }), false);
  assert.equal(await verifyPassword("CabSecure2026", {
    passwordScheme: "pbkdf2-sha256-v1", passwordSalt: "bad!",
    passwordHash: "bad!", passwordIterations: 310000
  }), false);
});

test("requires active account, exact phone and authorized role", () => {
  const account = {
    active: true, phone: "+919876543210", role: "driver",
    roles: ["driver"]
  };
  assert.equal(validateResolvedAccount(account, "driver", "+919876543210"), true);
  assert.equal(validateResolvedAccount(account, "admin", "+919876543210"), false);
  assert.equal(validateResolvedAccount(account, "driver", "+919999999999"), false);
  assert.equal(validateResolvedAccount({ ...account, active: false }, "driver", account.phone), false);
});
