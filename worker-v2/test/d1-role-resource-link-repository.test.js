import test from "node:test";
import assert from "node:assert/strict";
import { createD1RoleResourceLinkRepository } from "../src/auth/d1-role-resource-link-repository.js";

const principal = Object.freeze({
  accountId: "acct-1", uid: "uid-1", role: "driver",
  roles: Object.freeze(["customer", "driver"])
});
const row = {
  link_id: "link-1", account_id: "acct-1", role: "driver",
  resource_id: "driver-resource-1", status: "active",
  provisioned_by: "admin-uid-1", created_at: "2026-12-28T00:00:00Z",
  updated_at: "2026-12-28T00:00:00Z"
};

function fakeDb(firstResult = row) {
  const calls = [];
  return {
    calls,
    prepare(sql) {
      const call = { sql, values: null };
      calls.push(call);
      return {
        bind(...values) {
          call.values = values;
          return { async first() { return firstResult; } };
        }
      };
    }
  };
}

test("provisions only an allowed fresh role link through an active account lookup", async () => {
  const db = fakeDb(row);
  const repo = createD1RoleResourceLinkRepository(db);
  const link = await repo.provisionLink({
    linkId: "link-1", accountId: "acct-1", role: "driver",
    resourceId: "driver-resource-1", provisionedBy: "admin-uid-1"
  });
  assert.equal(link.accountId, "acct-1");
  assert.equal(link.role, "driver");
  assert.equal(link.resourceId, "driver-resource-1");
  assert.match(db.calls[0].sql, /INSERT INTO auth_role_resource_links/);
  assert.match(db.calls[0].sql, /a\.status = 'active'/);
  assert.deepEqual(db.calls[0].values, [
    "link-1", "acct-1", "driver", "driver-resource-1", "admin-uid-1"
  ]);
});

test("rejects unsupported roles and malformed identifiers before database access", async () => {
  const db = fakeDb();
  const repo = createD1RoleResourceLinkRepository(db);
  await assert.rejects(repo.provisionLink({
    linkId: "link-1", accountId: "acct-1", role: "applicant",
    resourceId: "admin-resource", provisionedBy: "admin-uid-1"
  }), /INVALID_ROLE_RESOURCE_LINK/);
  await assert.rejects(repo.provisionLink({
    linkId: "link-1", accountId: "", role: "driver",
    resourceId: "driver-resource-1", provisionedBy: "admin-uid-1"
  }), /INVALID_ROLE_RESOURCE_LINK/);
  assert.equal(db.calls.length, 0);
});

test("active lookup is scoped only by authenticated account and role", async () => {
  const db = fakeDb(row);
  const repo = createD1RoleResourceLinkRepository(db);
  const link = await repo.findActiveLinkForPrincipal(principal);
  assert.equal(link.resourceId, "driver-resource-1");
  assert.match(db.calls[0].sql, /l\.account_id = \?1/);
  assert.match(db.calls[0].sql, /l\.role = \?2/);
  assert.match(db.calls[0].sql, /l\.status = 'active'/);
  assert.deepEqual(db.calls[0].values, ["acct-1", "driver"]);
});

test("rejects malformed principals without querying", async () => {
  const db = fakeDb();
  const repo = createD1RoleResourceLinkRepository(db);
  assert.equal(await repo.findActiveLinkForPrincipal({
    accountId: "other-account", uid: "uid-1", role: "employee", roles: ["employee"]
  }), null);
  assert.equal(await repo.findActiveLinkForPrincipal({
    accountId: "acct-1", uid: "uid-1", role: "driver", roles: ["customer"]
  }), null);
  assert.equal(db.calls.length, 0);
});

test("revocation is restricted to the authenticated account and role and records its actor", async () => {
  const revoked = { ...row, status: "revoked", revoked_by: "admin-uid-2" };
  const db = fakeDb(revoked);
  const repo = createD1RoleResourceLinkRepository(db);
  const link = await repo.revokeActiveLinkForPrincipal(principal, "admin-uid-2");
  assert.equal(link.status, "revoked");
  assert.equal(link.revokedBy, "admin-uid-2");
  assert.match(db.calls[0].sql, /revoked_by = \?3/);
  assert.match(db.calls[0].sql, /WHERE account_id = \?1/);
  assert.match(db.calls[0].sql, /AND role = \?2/);
  assert.match(db.calls[0].sql, /status = 'active'/);
  assert.deepEqual(db.calls[0].values, ["acct-1", "driver", "admin-uid-2"]);
});

test("requires a D1 binding", () => {
  assert.throws(() => createD1RoleResourceLinkRepository(null), /D1 AUTH_DB binding/);
});


test("active lookup also requires the linked auth account to remain active", async () => {
  const db = fakeDb(row);
  const repo = createD1RoleResourceLinkRepository(db);
  await repo.findActiveLinkForPrincipal(principal);
  assert.match(db.calls[0].sql, /JOIN auth_accounts a ON a\.account_id = l\.account_id/);
  assert.match(db.calls[0].sql, /a\.status = 'active'/);
});

test("returns null when D1 reports no active link or a revoked row", async () => {
  const noLinkDb = fakeDb(null);
  const noLinkRepo = createD1RoleResourceLinkRepository(noLinkDb);
  assert.equal(await noLinkRepo.findActiveLinkForPrincipal(principal), null);

  const revokedDb = fakeDb({ ...row, status: "revoked" });
  const revokedRepo = createD1RoleResourceLinkRepository(revokedDb);
  assert.equal(await revokedRepo.findActiveLinkForPrincipal(principal), null);
});

test("supports provision, revoke, and reprovision as distinct active-link lifecycle steps", async () => {
  const results = [
    { ...row, link_id: "link-first", status: "active" },
    { ...row, link_id: "link-first", status: "revoked", revoked_by: "admin-uid-2" },
    { ...row, link_id: "link-second", resource_id: "driver-resource-2", status: "active" }
  ];
  const calls = [];
  const db = {
    prepare(sql) {
      const call = { sql, values: null };
      calls.push(call);
      return {
        bind(...values) {
          call.values = values;
          return { async first() { return results[calls.length - 1]; } };
        }
      };
    }
  };
  const repo = createD1RoleResourceLinkRepository(db);

  const first = await repo.provisionLink({
    linkId: "link-first", accountId: "acct-1", role: "driver",
    resourceId: "driver-resource-1", provisionedBy: "admin-uid-1"
  });
  assert.equal(first.status, "active");

  const revoked = await repo.revokeActiveLinkForPrincipal(principal, "admin-uid-2");
  assert.equal(revoked.linkId, "link-first");
  assert.equal(revoked.status, "revoked");
  assert.equal(revoked.revokedBy, "admin-uid-2");

  const second = await repo.provisionLink({
    linkId: "link-second", accountId: "acct-1", role: "driver",
    resourceId: "driver-resource-2", provisionedBy: "admin-uid-2"
  });
  assert.equal(second.linkId, "link-second");
  assert.equal(second.status, "active");

  assert.equal(calls.length, 3);
  assert.match(calls[0].sql, /INSERT INTO auth_role_resource_links/);
  assert.match(calls[1].sql, /UPDATE auth_role_resource_links/);
  assert.match(calls[1].sql, /status = 'active'/);
  assert.match(calls[2].sql, /INSERT INTO auth_role_resource_links/);
  assert.deepEqual(calls[2].values, [
    "link-second", "acct-1", "driver", "driver-resource-2", "admin-uid-2"
  ]);
});


test("supports the initial Admin account resource link", async () => {
  const adminRow = {
    ...row, link_id: "admin-link-1", account_id: "admin-account-1",
    role: "admin", resource_id: "admin-root"
  };
  const db = fakeDb(adminRow);
  const repo = createD1RoleResourceLinkRepository(db);
  const link = await repo.provisionLink({
    linkId: "admin-link-1", accountId: "admin-account-1", role: "admin",
    resourceId: "admin-root", provisionedBy: "bootstrap-operator"
  });
  assert.equal(link.role, "admin");
  assert.equal(link.resourceId, "admin-root");
  const adminPrincipal = {
    accountId: "admin-account-1", uid: "admin-uid-1",
    role: "admin", roles: ["admin"]
  };
  const resolved = await createD1RoleResourceLinkRepository(fakeDb(adminRow))
    .findActiveLinkForPrincipal(adminPrincipal);
  assert.equal(resolved.resourceId, "admin-root");
});
