import test from "node:test";
import assert from "node:assert/strict";
import { createRecruitmentService } from "../src/recruitment/service.js";

const applicationId = "application_123456";
const admin = { accountId: "admin-123", role: "admin" };
const applicant = { accountId: "applicant-123", role: "customer" };

function makeService(principal = admin) {
  const db = {
    prepare(sql) {
      return {
        bind() {
          return {
            async first() {
              if (sql.includes("SELECT status FROM recruitment_applications")) {
                return { status: "document_review" };
              }
              if (sql.includes("SELECT application_id FROM recruitment_applications")) {
                return { application_id: applicationId };
              }
              return null;
            },
            async all() { return { results: [] }; },
            async run() { return { meta: { changes: 1 } }; }
          };
        }
      };
    },
    async batch() { return [{ meta: { changes: 1 } }, { meta: { changes: 1 } }, { meta: { changes: 1 } }]; }
  };
  const authenticate = async () => principal;
  const roleResourceLinks = { findActiveLinkForPrincipal: async p => ({
    status: "active", accountId: p.accountId, role: p.role,
    resourceId: p.role === "admin" ? "admin-root" : "customer-resource"
  }) };
  return createRecruitmentService({ db, authenticate, roleResourceLinks });
}

test("Admin can schedule an interview with validated future date and mode", async () => {
  const service = makeService();
  const scheduledAt = new Date(Date.now() + 86400000).toISOString();
  const result = await service.scheduleInterview("token", applicationId, {
    scheduledAt, mode: "video", instructions: "Use the private meeting link."
  });
  assert.equal(result.applicationId, applicationId);
  assert.equal(result.mode, "video");
  assert.equal(result.result, "pending");
});

test("interview scheduling rejects invalid date, mode and unknown fields", async () => {
  const service = makeService();
  await assert.rejects(service.scheduleInterview("token", applicationId, {
    scheduledAt: "tomorrow", mode: "video"
  }), /INVALID_INTERVIEW/);
  await assert.rejects(service.scheduleInterview("token", applicationId, {
    scheduledAt: new Date(Date.now() + 86400000).toISOString(), mode: "unknown"
  }), /INVALID_INTERVIEW/);
  await assert.rejects(service.scheduleInterview("token", applicationId, {
    scheduledAt: new Date(Date.now() + 86400000).toISOString(), mode: "video", admin: true
  }), /INVALID_INTERVIEW/);
});

test("applicants cannot schedule interviews or set interview results", async () => {
  const service = makeService(applicant);
  await assert.rejects(service.scheduleInterview("token", applicationId, {
    scheduledAt: new Date(Date.now() + 86400000).toISOString(), mode: "phone"
  }), /FORBIDDEN/);
  await assert.rejects(service.updateInterviewResult("token", applicationId,
    "interview_123456", "passed"), /FORBIDDEN/);
});

test("applicant interview listing is scoped to their own application", async () => {
  const service = makeService(applicant);
  const result = await service.listOwnInterviews("token", applicationId);
  assert.deepEqual(result, []);
  await assert.rejects(service.listOwnInterviews("token", "not-valid"), /FORBIDDEN/);
});
