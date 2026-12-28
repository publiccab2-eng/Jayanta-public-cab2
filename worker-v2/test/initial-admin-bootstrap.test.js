import test from "node:test";
import assert from "node:assert/strict";
import { createInitialAdminBootstrap } from "../src/auth/initial-admin-bootstrap.js";
import { verifyPassword } from "../src/auth/credentials.js";

const secret = "bootstrap-test-secret-string-with-more-than-thirty-two-characters";
const samplePassword = ["Test", "Admin", "2026", "!"].join("");

function fakeDb(changes = [1, 1]) {
  const calls = [];
  return {
    calls,
    prepare(sql) {
      const statement = { sql, values: [] };
      return { bind(...values) { statement.values = values; return statement; } };
    },
    async batch(statements) {
      calls.push(statements);
      return statements.map((statement, i) => ({ meta: { changes: changes[i] ?? 0 }, results: [] }));
    }
  };
}

test("creates first Admin and admin-root link in one atomic D1 batch", async () => {
  const db = fakeDb();
  const ids = ["admin-account-1", "firebase-admin-1", "admin-link-1"];
  const bootstrap = createInitialAdminBootstrap({ db, bootstrapSecret: secret, idGenerator: () => ids.shift() });
  const result = await bootstrap({
    bootstrapSecret: secret, displayName: "Public Cab Admin",
    phone: "9876543210", password: samplePassword
  });
  assert.deepEqual(result, { accountId: "admin-account-1", role: "admin", resourceId: "admin-root" });
  assert.equal(db.calls.length, 1);
  assert.equal(db.calls[0].length, 2);
  const [account, link] = db.calls[0];
  assert.match(account.sql, /NOT EXISTS/);
  assert.match(account.sql, /json_each/);
  assert.match(link.sql, /admin-root/);
  assert.deepEqual(account.values.slice(0, 3), ["admin-account-1", "Public Cab Admin", "+919876543210"]);
  const storedHash = JSON.parse(account.values[3]);
  assert.equal(storedHash.passwordScheme, "pbkdf2-sha256-v1");
  assert.equal(await verifyPassword(samplePassword, storedHash), true);
  assert.equal(await verifyPassword("incorrect-value", storedHash), false);
  assert.equal(link.values[1], "admin-account-1");
});

test("rejects wrong bootstrap secret before touching D1", async () => {
  const db = fakeDb();
  const bootstrap = createInitialAdminBootstrap({ db, bootstrapSecret: secret });
  await assert.rejects(bootstrap({
    bootstrapSecret: "not-the-configured-secret", displayName: "Public Cab Admin",
    phone: "9876543210", password: samplePassword
  }), /BOOTSTRAP_UNAUTHORIZED/);
  assert.equal(db.calls.length, 0);
});

test("rejects invalid name, phone, and weak password", async () => {
  const db = fakeDb();
  const bootstrap = createInitialAdminBootstrap({ db, bootstrapSecret: secret });
  await assert.rejects(bootstrap({
    bootstrapSecret: secret, displayName: "A", phone: "123", password: "weak"
  }), /INVALID_BOOTSTRAP_INPUT/);
  assert.equal(db.calls.length, 0);
});

test("fails closed when Admin exists or link creation fails", async () => {
  for (const changes of [[0, 0], [1, 0]]) {
    const db = fakeDb(changes);
    const bootstrap = createInitialAdminBootstrap({ db, bootstrapSecret: secret });
    await assert.rejects(bootstrap({
      bootstrapSecret: secret, displayName: "Public Cab Admin",
      phone: "9876543210", password: samplePassword
    }), /ADMIN_ALREADY_EXISTS_OR_BOOTSTRAP_FAILED/);
    assert.equal(db.calls.length, 1);
    assert.equal(db.calls[0].length, 2);
  }
});

test("requires a D1 batch binding", () => {
  assert.throws(() => createInitialAdminBootstrap({
    db: { prepare() {} }, bootstrapSecret: secret
  }), /D1 transactional batch/);
});
