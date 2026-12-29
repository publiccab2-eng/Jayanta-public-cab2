import test from "node:test";
import assert from "node:assert/strict";
import { validatePartnerRoleRecord } from "../src/legacy-partner-role.js";

test("accepts an exact Manager/staff role, node key and phone binding", () => {
  const result = validatePartnerRoleRecord({
    role: "staff",
    key: "STFF_9876543210",
    record: { id: "STFF_9876543210", role: "staff", phone: "9876543210", password: "not-returned" }
  });
  assert.deepEqual(result, {
    role: "staff", node: "partners", key: "STFF_9876543210", phone: "9876543210"
  });
  assert.equal(Object.hasOwn(result, "password"), false);
});

test("accepts an exact Field Worker role and key", () => {
  const result = validatePartnerRoleRecord({
    role: "worker",
    key: "FW_9876543210",
    record: { id: "FW_9876543210", role: "worker", phone: "+91 98765 43210" }
  });
  assert.equal(result?.role, "worker");
});

test("rejects cross-role use of a Manager record as Field Worker", () => {
  assert.equal(validatePartnerRoleRecord({
    role: "worker",
    key: "STFF_9876543210",
    record: { id: "STFF_9876543210", role: "staff", phone: "9876543210" }
  }), null);
});

test("rejects a mismatched role even when the key prefix matches", () => {
  assert.equal(validatePartnerRoleRecord({
    role: "staff",
    key: "STFF_9876543210",
    record: { id: "STFF_9876543210", role: "worker", phone: "9876543210" }
  }), null);
});

test("rejects phone/key and record-id mismatches", () => {
  assert.equal(validatePartnerRoleRecord({
    role: "worker",
    key: "FW_9876543210",
    record: { id: "FW_9876543210", role: "worker", phone: "9876543211" }
  }), null);
  assert.equal(validatePartnerRoleRecord({
    role: "worker",
    key: "FW_9876543210",
    record: { id: "FW_9876543211", role: "worker", phone: "9876543210" }
  }), null);
});

test("fails closed for unknown roles, malformed phones and invalid records", () => {
  assert.equal(validatePartnerRoleRecord({ role: "manager", key: "STFF_9876543210", record: { id: "STFF_9876543210", role: "staff", phone: "9876543210" } }), null);
  assert.equal(validatePartnerRoleRecord({ role: "staff", key: "STFF_123", record: { id: "STFF_123", role: "staff", phone: "123" } }), null);
  assert.equal(validatePartnerRoleRecord({ role: "staff", key: "STFF_9876543210", record: [] }), null);
});
