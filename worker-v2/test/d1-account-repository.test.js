import test from "node:test";
import assert from "node:assert/strict";
import { createD1AccountRepository } from "../src/auth/d1-account-repository.js";

function fakeDb(row) {
  let bound;
  return {
    get bound() { return bound; },
    prepare(sql) {
      assert.match(sql, /FROM auth_accounts/);
      return {
        bind(...values) { bound = values; return this; },
        async first() { return row; }
      };
    }
  };
}

const validRow = {
  account_id: "acct-1",
  display_name: "Public Cab Admin",
  phone_e164: "+919876543210",
  roles_json: '["customer","driver"]',
  password_hash_json: '{"passwordScheme":"pbkdf2-sha256-v1","passwordIterations":210000,"passwordSalt":"MDEyMzQ1Njc4OWFiY2RlZg","passwordHash":"MDEyMzQ1Njc4OWFiY2RlZg"}',
  firebase_uid: "firebase-uid-1",
  auth_version: 2,
  account_path: "accounts/acct-1",
  status: "active"
};

test("returns only requested role and maps the fresh account record", async () => {
  const db = fakeDb(validRow);
  const repo = createD1AccountRepository(db);
  const account = await repo.findLoginAccount({
    phone: "+919876543210", role: "driver"
  });
  assert.deepEqual(db.bound, ["+919876543210"]);
  assert.equal(account.accountId, "acct-1");
  assert.equal(account.displayName, "Public Cab Admin");
  assert.equal(account.role, "driver");
  assert.deepEqual(account.roles, ["customer", "driver"]);
  assert.equal(account.firebaseUid, "firebase-uid-1");
  assert.equal(account.authVersion, 2);
  assert.equal(account.active, true);
  assert.equal(account.passwordScheme, "pbkdf2-sha256-v1");
  assert.equal(account.passwordIterations, 210000);
});

test("rejects invalid phone or role before querying", async () => {
  let called = false;
  const db = { prepare() { called = true; throw new Error("unexpected"); } };
  const repo = createD1AccountRepository(db);
  assert.equal(await repo.findLoginAccount({ phone: "9876543210", role: "driver" }), null);
  assert.equal(await repo.findLoginAccount({ phone: "+919876543210", role: "root" }), null);
  assert.equal(called, false);
});

test("rejects disabled accounts and accounts without requested role", async () => {
  assert.equal(await createD1AccountRepository(fakeDb({
    ...validRow, status: "disabled"
  })).findLoginAccount({ phone: "+919876543210", role: "driver" }), null);

  assert.equal(await createD1AccountRepository(fakeDb({
    ...validRow, roles_json: '["customer"]'
  })).findLoginAccount({ phone: "+919876543210", role: "driver" }), null);
});

test("fails closed on malformed roles and password hash records", async () => {
  assert.equal(await createD1AccountRepository(fakeDb({
    ...validRow, roles_json: '["customer","root"]'
  })).findLoginAccount({ phone: "+919876543210", role: "driver" }), null);

  assert.equal(await createD1AccountRepository(fakeDb({
    ...validRow, password_hash_json: "not-json"
  })).findLoginAccount({ phone: "+919876543210", role: "driver" }), null);
});

test("requires a D1 binding", () => {
  assert.throws(() => createD1AccountRepository(null), /D1 AUTH_DB binding/);
});


test("uses parameterized exact-match lookups for phone and Firebase UID", async () => {
  const calls = [];
  const db = {
    prepare(sql) {
      calls.push({ sql, values: null });
      return {
        bind(...values) {
          calls[calls.length - 1].values = values;
          return { async first() { return null; } };
        }
      };
    }
  };
  const repo = createD1AccountRepository(db);
  assert.equal(await repo.findLoginAccount({
    phone: "+919876543210", role: "customer"
  }), null);
  assert.equal(await repo.findSessionAccountByUid("firebase-uid-safe"), null);
  assert.equal(calls.length, 2);
  assert.match(calls[0].sql, /WHERE phone_e164 = \?1\s+LIMIT 1/);
  assert.deepEqual(calls[0].values, ["+919876543210"]);
  assert.match(calls[1].sql, /WHERE firebase_uid = \?1\s+LIMIT 1/);
  assert.deepEqual(calls[1].values, ["firebase-uid-safe"]);
  assert.equal(calls.some(call =>
    call.sql.includes("+919876543210") || call.sql.includes("firebase-uid-safe")
  ), false);
});

test("rejects duplicate and unknown role entries in account records", async () => {
  for (const rolesJson of [
    '["customer","customer"]',
    '["customer","super_admin"]',
    '"customer"',
    '[]'
  ]) {
    const account = await createD1AccountRepository(fakeDb({
      ...validRow, roles_json: rolesJson
    })).findLoginAccount({ phone: "+919876543210", role: "customer" });
    assert.equal(account, null);
  }
});


test("rejects malformed identity and auth-version fields in login and session mappings", async () => {
  const repo = createD1AccountRepository(fakeDb(validRow));
  for (const patch of [
    { account_id: "" },
    { account_id: "x".repeat(129) },
    { firebase_uid: "" },
    { firebase_uid: "x".repeat(129) },
    { account_path: "" },
    { account_path: "x".repeat(513) },
    { auth_version: 0 },
    { auth_version: "not-a-number" },
    { phone_e164: "not-a-phone" }
  ]) {
    const row = { ...validRow, ...patch };
    const mapped = createD1AccountRepository(fakeDb(row));
    assert.equal(await mapped.findLoginAccount({
      phone: "+919876543210", role: "customer"
    }), null);
    assert.equal(await mapped.findSessionAccountByUid("firebase-uid-1"), null);
  }
  assert.equal(await repo.findSessionAccountByUid("firebase-uid-1") !== null, true);
});
