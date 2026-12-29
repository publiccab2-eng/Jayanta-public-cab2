import test from "node:test";
import assert from "node:assert/strict";
import {
  LEGACY_ROLE_SOURCES,
  createReviewedLegacyAccountResolver,
  isLegacyRoleRecordMatch
} from "../src/legacy-role-policy.js";

test("maps only source-verified driver, service provider and partner staff roles", () => {
  assert.deepEqual(LEGACY_ROLE_SOURCES, {
    driver: "drivers",
    serviceprovider: "serviceProviders",
    manager: "partners",
    worker: "partners"
  });
});

test("requires the stored role discriminator for shared partner records", () => {
  assert.equal(isLegacyRoleRecordMatch({ role: "manager", node: "partners", record: { role: "manager" } }), true);
  assert.equal(isLegacyRoleRecordMatch({ role: "worker", node: "partners", record: { role: "worker" } }), true);
  assert.equal(isLegacyRoleRecordMatch({ role: "manager", node: "partners", record: { role: "worker" } }), false);
  assert.equal(isLegacyRoleRecordMatch({ role: "worker", node: "partners", record: { role: "manager" } }), false);
  assert.equal(isLegacyRoleRecordMatch({ role: "worker", node: "partners", record: {} }), false);
});

test("rejects cross-node role substitution and malformed records", () => {
  assert.equal(isLegacyRoleRecordMatch({ role: "driver", node: "partners", record: { role: "driver" } }), false);
  assert.equal(isLegacyRoleRecordMatch({ role: "serviceprovider", node: "drivers", record: {} }), false);
  assert.equal(isLegacyRoleRecordMatch({ role: "driver", node: "drivers", record: null }), false);
  assert.equal(isLegacyRoleRecordMatch({ role: "admin", node: "team", record: { role: "admin" } }), false);
});

test("reviewed resolver applies role policy before eligibility", async () => {
  const events = [];
  const resolve = createReviewedLegacyAccountResolver({
    readCandidates: async ({ role, node, phone }) => {
      events.push(["read", role, node]);
      return [{
        key: "synthetic-" + role,
        record: { phone, role: role === "manager" ? "manager" : role }
      }];
    },
    isEligible: async ({ role }) => {
      events.push(["eligible", role]);
      return true;
    }
  });

  const manager = await resolve({ role: "manager", phone: "9876543210" });
  assert.equal(manager.legacyNode, "partners");
  assert.equal(manager.legacyKey, "synthetic-manager");
  assert.deepEqual(events, [
    ["read", "manager", "partners"],
    ["eligible", "manager"]
  ]);
});

test("reviewed resolver denies a partner record whose role differs", async () => {
  const resolve = createReviewedLegacyAccountResolver({
    readCandidates: async ({ phone }) => [{
      key: "synthetic-field-worker",
      record: { phone, role: "worker" }
    }],
    isEligible: async () => {
      assert.fail("Eligibility must not run for a role-mismatched record.");
    }
  });

  await assert.rejects(resolve({ role: "manager", phone: "9876543210" }), {
    status: 403,
    message: "The account record does not belong to the requested role."
  });
});

test("does not invent Customer or company-owner mappings", async () => {
  const resolve = createReviewedLegacyAccountResolver({
    readCandidates: async () => {
      assert.fail("Unsupported roles must be rejected before data access.");
    },
    isEligible: async () => true
  });
  await assert.rejects(resolve({ role: "customer", phone: "9876543210" }), { status: 403 });
  await assert.rejects(resolve({ role: "admin", phone: "9876543210" }), { status: 403 });
});
