import test from "node:test";
import assert from "node:assert/strict";
import { createLegacyAccountResolver } from "../src/legacy-account-mapping.js";

const record = { phone: "9876543210", name: "Synthetic User", password: "never-return-this" };

function setup({
  candidates = [{ key: "synthetic-driver-key", record }],
  eligible = true,
  roleMatches = true,
  readError = null
} = {}) {
  const calls = { reads: [], roles: [], eligibility: [] };
  const resolve = createLegacyAccountResolver({
    roleSources: { driver: "drivers", customer: "customers" },
    readCandidates: async args => {
      calls.reads.push(args);
      if (readError) throw readError;
      return candidates;
    },
    isRoleRecordMatch: async context => {
      calls.roles.push(context);
      return roleMatches;
    },
    isEligible: async context => {
      calls.eligibility.push(context);
      return eligible;
    }
  });
  return { resolve, calls };
}

test("resolves one role-scoped account without returning credentials", async () => {
  const { resolve, calls } = setup();
  const result = await resolve({ role: "driver", phone: "+91 98765-43210" });
  assert.deepEqual(result, {
    role: "driver", legacyNode: "drivers", legacyKey: "synthetic-driver-key", phone: "9876543210"
  });
  assert.equal(Object.hasOwn(result, "password"), false);
  assert.deepEqual(calls.reads[0], { role: "driver", node: "drivers", phone: "9876543210" });
  assert.equal(calls.roles.length, 1);
  assert.equal(calls.eligibility.length, 1);
});

test("rejects unsupported roles and malformed phone numbers before reading", async () => {
  const { resolve, calls } = setup();
  await assert.rejects(resolve({ role: "admin", phone: "9876543210" }), { status: 403 });
  await assert.rejects(resolve({ role: "driver", phone: "123" }), { status: 403 });
  assert.equal(calls.reads.length, 0);
});

test("rejects missing and ambiguous account matches", async () => {
  for (const candidates of [[], [{ key: "one", record }, { key: "two", record }]]) {
    const { resolve, calls } = setup({ candidates });
    await assert.rejects(resolve({ role: "driver", phone: "9876543210" }), { status: 403 });
    assert.equal(calls.roles.length, 0);
    assert.equal(calls.eligibility.length, 0);
  }
});

test("rejects mismatched phone, malformed candidate, wrong role and inactive account", async () => {
  const cases = [
    [{ key: "wrong-phone", record: { phone: "9000000000" } }, true, true],
    [{ key: "", record }, true, true],
    [{ key: "missing-record" }, true, true],
    [{ key: "wrong-role", record }, true, false],
    [{ key: "inactive", record }, false, true]
  ];
  for (const [candidate, eligible, roleMatches] of cases) {
    const { resolve } = setup({ candidates: [candidate], eligible, roleMatches });
    await assert.rejects(resolve({ role: "driver", phone: "9876543210" }), { status: 403 });
  }
});

test("fails closed when source, role or eligibility policy errors", async () => {
  const sourceFailure = setup({ readError: new Error("unavailable") });
  await assert.rejects(sourceFailure.resolve({ role: "driver", phone: "9876543210" }), { status: 403 });

  const roleFailure = createLegacyAccountResolver({
    roleSources: { driver: "drivers" },
    readCandidates: async () => [{ key: "synthetic-driver-key", record }],
    isRoleRecordMatch: async () => { throw new Error("role policy unavailable"); },
    isEligible: async () => true
  });
  await assert.rejects(roleFailure({ role: "driver", phone: "9876543210" }), { status: 403 });

  const eligibilityFailure = createLegacyAccountResolver({
    roleSources: { driver: "drivers" },
    readCandidates: async () => [{ key: "synthetic-driver-key", record }],
    isRoleRecordMatch: async () => true,
    isEligible: async () => { throw new Error("policy unavailable"); }
  });
  await assert.rejects(eligibilityFailure({ role: "driver", phone: "9876543210" }), { status: 403 });
});

test("rejects invalid source configuration and missing role policy", () => {
  assert.throws(() => createLegacyAccountResolver({
    roleSources: {}, readCandidates: async () => [], isRoleRecordMatch: async () => true,
    isEligible: async () => true
  }), /must not be empty/);
  assert.throws(() => createLegacyAccountResolver({
    roleSources: { "bad role": "drivers" }, readCandidates: async () => [],
    isRoleRecordMatch: async () => true, isEligible: async () => true
  }), /invalid role or node/);
  assert.throws(() => createLegacyAccountResolver({
    roleSources: { driver: "drivers" }, readCandidates: async () => [], isEligible: async () => true
  }), /role identity/);
});

test("keeps every role lookup confined to its configured source node", async () => {
  const reads = [];
  const resolver = createLegacyAccountResolver({
    roleSources: { driver: "drivers", customer: "customers" },
    readCandidates: async ({ role, node, phone }) => {
      reads.push({ role, node, phone });
      return [{ key: role + "-only-key", record: { phone, password: "synthetic-secret" } }];
    },
    isRoleRecordMatch: async ({ role, node }) =>
      (role === "driver" && node === "drivers") || (role === "customer" && node === "customers"),
    isEligible: async () => true
  });

  const driver = await resolver({ role: "driver", phone: "9876543210" });
  const customer = await resolver({ role: "customer", phone: "9876543210" });
  assert.equal(driver.legacyNode, "drivers");
  assert.equal(customer.legacyNode, "customers");
  assert.deepEqual(reads.map(({ role, node }) => ({ role, node })), [
    { role: "driver", node: "drivers" }, { role: "customer", node: "customers" }
  ]);
  assert.equal(JSON.stringify(driver).includes("synthetic-secret"), false);
  assert.equal(JSON.stringify(customer).includes("synthetic-secret"), false);
});

test("does not fall back to another role source when requested role has no match", async () => {
  const reads = [];
  const resolver = createLegacyAccountResolver({
    roleSources: { driver: "drivers", customer: "customers" },
    readCandidates: async ({ role, node }) => {
      reads.push({ role, node });
      return role === "customer"
        ? [{ key: "customer-only-key", record: { phone: "9876543210" } }]
        : [];
    },
    isRoleRecordMatch: async () => true,
    isEligible: async () => true
  });
  await assert.rejects(resolver({ role: "driver", phone: "9876543210" }), {
    status: 403, message: "No matching account was found."
  });
  assert.deepEqual(reads, [{ role: "driver", node: "drivers" }]);
});
