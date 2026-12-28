import test from "node:test";
import assert from "node:assert/strict";
import { createRecruitmentService } from "../src/recruitment/service.js";

function serviceFor({ principal, link, db } = {}) {
  const database = db || {
    prepare() { throw new Error("Database must not be accessed in this test"); }
  };
  return createRecruitmentService({
    db: database,
    authenticate: async token => {
      assert.equal(token, "verified-session-token-123456");
      return principal || { accountId: "account-123", role: "customer" };
    },
    roleResourceLinks: {
      findActiveLinkForPrincipal: async () => link === undefined
        ? { status: "active", accountId: "account-123", role: "customer", resourceId: "customer-123" }
        : link
    }
  });
}

const token = "verified-session-token-123456";
const validApplication = {
  fullName: "Applicant Name",
  phone: "9876543210",
  position: "Driver"
};

test("rejects a revoked or mismatched role-resource link before database access", async () => {
  const revoked = serviceFor({ link: {
    status: "revoked", accountId: "account-123", role: "customer", resourceId: "customer-123"
  } });
  await assert.rejects(revoked.submit(token, validApplication), /FORBIDDEN/);

  const mismatched = serviceFor({ link: {
    status: "active", accountId: "someone-else", role: "customer", resourceId: "customer-123"
  } });
  await assert.rejects(mismatched.listOwn(token), /FORBIDDEN/);
});

test("only applicant roles may submit and view their own applications", async () => {
  const admin = serviceFor({
    principal: { accountId: "admin-1", role: "admin" },
    link: { status: "active", accountId: "admin-1", role: "admin", resourceId: "admin-root" }
  });
  await assert.rejects(admin.submit(token, validApplication), /FORBIDDEN/);
  await assert.rejects(admin.listOwn(token), /FORBIDDEN/);
});

test("Admin authorization requires both admin role and the admin-root resource", async () => {
  const customer = serviceFor();
  await assert.rejects(customer.listAdmin(token), /FORBIDDEN/);

  const wrongAdminResource = serviceFor({
    principal: { accountId: "admin-1", role: "admin" },
    link: { status: "active", accountId: "admin-1", role: "admin", resourceId: "customer-123" }
  });
  await assert.rejects(wrongAdminResource.listAdmin(token), /FORBIDDEN/);
});

test("application payload rejects invalid phone, unknown fields, and oversized values", async () => {
  const service = serviceFor();
  await assert.rejects(service.submit(token, { ...validApplication, phone: "12345" }),
    /INVALID_APPLICATION/);
  await assert.rejects(service.submit(token, { ...validApplication, isAdmin: true }),
    /INVALID_APPLICATION/);
  await assert.rejects(service.submit(token, { ...validApplication, about: "x".repeat(3001) }),
    /INVALID_APPLICATION/);
});

test("Admin status transition rejects invalid IDs and invalid transition names", async () => {
  const admin = serviceFor({
    principal: { accountId: "admin-1", role: "admin" },
    link: { status: "active", accountId: "admin-1", role: "admin", resourceId: "admin-root" }
  });
  await assert.rejects(admin.updateStatus(token, "bad-id", "selected"), /INVALID_STATUS_UPDATE/);
  await assert.rejects(admin.updateStatus(token, "abcdefghijkl", "unknown"), /INVALID_STATUS_UPDATE/);
});
