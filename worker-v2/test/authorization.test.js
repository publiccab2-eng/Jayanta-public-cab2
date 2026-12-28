import test from "node:test";
import assert from "node:assert/strict";
import {
  authorizeRole, ownsAccountResource, authorizeOwnedResource
} from "../src/auth/authorization.js";

const customer = {
  uid: "firebase-customer-1",
  accountId: "customer-account-1",
  role: "customer",
  roles: ["customer"]
};

test("authorization is default-deny for missing or malformed principal", () => {
  assert.equal(authorizeRole(null, ["customer"]), false);
  assert.equal(authorizeRole({}, ["customer"]), false);
  assert.equal(authorizeRole({ ...customer, role: "admin" }, ["customer"]), false);
  assert.equal(authorizeRole(customer, []), false);
  assert.equal(authorizeRole(customer, ["unknown-role"]), false);
});

test("role authorization requires an explicit allow-list match", () => {
  assert.equal(authorizeRole(customer, ["customer"]), true);
  assert.equal(authorizeRole(customer, ["driver"]), false);
  assert.equal(authorizeRole(customer, ["customer", "driver"]), true);
});

test("ownership is based on server-resolved resource owner and exact account id", () => {
  assert.equal(ownsAccountResource(customer, { ownerAccountId: "customer-account-1" }), true);
  assert.equal(ownsAccountResource(customer, { ownerAccountId: "another-account" }), false);
  assert.equal(ownsAccountResource(customer, { ownerAccountId: "customer-account-1 " }), false);
  assert.equal(ownsAccountResource(customer, { ownerAccountId: "customer-account-1", accountId: "another-account" }), true);
  assert.equal(ownsAccountResource(customer, null), false);
});

test("owned-resource authorization requires both role and ownership", () => {
  assert.equal(authorizeOwnedResource(customer, ["customer"], {
    ownerAccountId: "customer-account-1"
  }), true);
  assert.equal(authorizeOwnedResource(customer, ["driver"], {
    ownerAccountId: "customer-account-1"
  }), false);
  assert.equal(authorizeOwnedResource(customer, ["customer"], {
    ownerAccountId: "another-account"
  }), false);
});
