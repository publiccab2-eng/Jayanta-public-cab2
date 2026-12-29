import test from "node:test";
import assert from "node:assert/strict";
import { LEGACY_ROLE_SOURCES, isLegacyRoleRecordMatch } from "../src/legacy-role-policy.js";

test("maps only source-verified driver, service provider and partner staff roles", () => {
  assert.deepEqual(LEGACY_ROLE_SOURCES, {
    driver: "drivers",
    serviceprovider: "serviceProviders",
    manager: "partners",
    worker: "partners"
  });
});

test("requires the stored role discriminator for shared partner records", () => {
  assert.equal(isLegacyRoleRecordMatch({
    role: "manager", node: "partners", record: { role: "manager" }
  }), true);
  assert.equal(isLegacyRoleRecordMatch({
    role: "worker", node: "partners", record: { role: "worker" }
  }), true);
  assert.equal(isLegacyRoleRecordMatch({
    role: "manager", node: "partners", record: { role: "worker" }
  }), false);
  assert.equal(isLegacyRoleRecordMatch({
    role: "worker", node: "partners", record: { role: "manager" }
  }), false);
  assert.equal(isLegacyRoleRecordMatch({
    role: "worker", node: "partners", record: {}
  }), false);
});

test("rejects cross-node role substitution and malformed records", () => {
  assert.equal(isLegacyRoleRecordMatch({
    role: "driver", node: "partners", record: { role: "driver" }
  }), false);
  assert.equal(isLegacyRoleRecordMatch({
    role: "serviceprovider", node: "drivers", record: {}
  }), false);
  assert.equal(isLegacyRoleRecordMatch({
    role: "driver", node: "drivers", record: null
  }), false);
  assert.equal(isLegacyRoleRecordMatch({
    role: "admin", node: "team", record: { role: "admin" }
  }), false);
});
