import test from "node:test";
import assert from "node:assert/strict";
import { createRoleResourceAdminService } from "../src/auth/role-resource-admin-service.js";

const admin = Object.freeze({ uid: "admin-uid-1", accountId: "admin-account",
  role: "admin", roles: Object.freeze(["admin"]) });
const token = "verified-admin-firebase-id-token-123";

function fixture(principal = admin) {
  const calls = [];
  const service = createRoleResourceAdminService({
    async authenticate(value) {
      calls.push(["authenticate", value]);
      if (!principal) throw new Error("UNAUTHORIZED");
      return principal;
    },
    roleResourceLinks: {
      async provisionLink(input) { calls.push(["provision", input]); return input; },
      async revokeActiveLinkForPrincipal(input, actor) {
        calls.push(["revoke", input, actor]); return { status: "revoked" };
      }
    },
    idGenerator: () => "generated-link-1"
  });
  return { service, calls };
}

test("admin provisioning derives provisionedBy from the verified session", async () => {
  const { service, calls } = fixture();
  const result = await service.provision(token, {
    accountId: "driver-account-1", role: "driver", resourceId: "driver-resource-1"
  });
  assert.equal(result.provisionedBy, "admin-uid-1");
  assert.equal(result.linkId, "generated-link-1");
  assert.deepEqual(calls[1], ["provision", {
    linkId: "generated-link-1", accountId: "driver-account-1", role: "driver",
    resourceId: "driver-resource-1", provisionedBy: "admin-uid-1"
  }]);
});

test("non-admin sessions cannot provision or revoke", async () => {
  const { service, calls } = fixture({ ...admin, role: "driver", roles: ["driver", "admin"] });
  await assert.rejects(service.provision(token, {
    accountId: "acct-1", role: "driver", resourceId: "res-1"
  }), /FORBIDDEN/);
  await assert.rejects(service.revoke(token, { accountId: "acct-1", role: "driver" }), /FORBIDDEN/);
  assert.equal(calls.filter(call => call[0] === "provision" || call[0] === "revoke").length, 0);
});

test("revocation derives revokedBy from the verified session", async () => {
  const { service, calls } = fixture();
  await service.revoke(token, { accountId: "driver-account-1", role: "driver" });
  assert.deepEqual(calls[1], ["revoke", {
    accountId: "driver-account-1", role: "driver", roles: ["driver"]
  }, "admin-uid-1"]);
});

test("rejects client-supplied actor fields and unsupported target roles", async () => {
  const { service, calls } = fixture();
  await assert.rejects(service.provision(token, {
    accountId: "acct-1", role: "driver", resourceId: "res-1",
    provisionedBy: "attacker"
  }), /INVALID_REQUEST/);
  await assert.rejects(service.revoke(token, {
    accountId: "acct-1", role: "admin", revokedBy: "attacker"
  }), /INVALID_REQUEST/);
  assert.equal(calls.filter(call => call[0] === "provision" || call[0] === "revoke").length, 0);
});

test("rejects malformed identifiers and invalid tokens", async () => {
  const { service } = fixture();
  await assert.rejects(service.provision(token, {
    accountId: "", role: "driver", resourceId: "res-1"
  }), /INVALID_REQUEST/);
  await assert.rejects(service.provision("short", {
    accountId: "acct-1", role: "driver", resourceId: "res-1"
  }), /UNAUTHORIZED/);
});

test("rejects invalid authenticated principals", async () => {
  const { service } = fixture({ uid: "not valid", role: "admin", roles: ["admin"] });
  await assert.rejects(service.provision(token, {
    accountId: "acct-1", role: "driver", resourceId: "res-1"
  }), /FORBIDDEN/);
});
