import test from "node:test";
import assert from "node:assert/strict";
import { createMeService } from "../src/auth/me-service.js";

const principal = Object.freeze({
  uid: "firebase-uid-1",
  accountId: "account-1",
  role: "driver",
  roles: Object.freeze(["driver"])
});

test("returns resource only after authenticating and resolving an active matching link", async () => {
  const calls = [];
  const service = createMeService({
    async authenticate(token) {
      calls.push(["authenticate", token]);
      return principal;
    },
    roleResourceLinks: {
      async findActiveLinkForPrincipal(value) {
        calls.push(["lookup", value]);
        return {
          accountId: "account-1",
          role: "driver",
          resourceId: "driver-resource-1",
          status: "active"
        };
      }
    }
  });

  const result = await service("verified-firebase-id-token-123");
  assert.equal(result.principal, principal);
  assert.equal(result.resourceId, "driver-resource-1");
  assert.deepEqual(calls, [
    ["authenticate", "verified-firebase-id-token-123"],
    ["lookup", principal]
  ]);
});

test("returns no resource when the authenticated principal has no active link", async () => {
  const service = createMeService({
    async authenticate() { return principal; },
    roleResourceLinks: {
      async findActiveLinkForPrincipal() { return null; }
    }
  });
  assert.equal(await service("verified-firebase-id-token-123"), null);
});

test("fails closed for revoked, mismatched-account or mismatched-role links", async t => {
  const cases = [
    ["revoked link", { accountId: "account-1", role: "driver", resourceId: "r1", status: "revoked" }],
    ["other account", { accountId: "account-2", role: "driver", resourceId: "r1", status: "active" }],
    ["other role", { accountId: "account-1", role: "customer", resourceId: "r1", status: "active" }],
    ["missing resource", { accountId: "account-1", role: "driver", resourceId: "", status: "active" }]
  ];
  for (const [name, link] of cases) {
    await t.test(name, async () => {
      const service = createMeService({
        async authenticate() { return principal; },
        roleResourceLinks: {
          async findActiveLinkForPrincipal() { return link; }
        }
      });
      assert.equal(await service("verified-firebase-id-token-123"), null);
    });
  }
});

test("does not perform lookup when authentication rejects the token", async () => {
  let lookupCalled = false;
  const service = createMeService({
    async authenticate() { throw new Error("UNAUTHORIZED"); },
    roleResourceLinks: {
      async findActiveLinkForPrincipal() {
        lookupCalled = true;
        return null;
      }
    }
  });
  await assert.rejects(
    service("verified-firebase-id-token-123"),
    /UNAUTHORIZED/
  );
  assert.equal(lookupCalled, false);
});

test("rejects malformed tokens before authentication", async () => {
  let authenticateCalled = false;
  const service = createMeService({
    async authenticate() {
      authenticateCalled = true;
      return principal;
    },
    roleResourceLinks: {
      async findActiveLinkForPrincipal() { return null; }
    }
  });
  await assert.rejects(service("short"), /UNAUTHORIZED/);
  assert.equal(authenticateCalled, false);
});
