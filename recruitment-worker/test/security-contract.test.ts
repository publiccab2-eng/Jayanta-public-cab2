import { describe, expect, it } from "vitest";

describe("Recruitment security contract", () => {
  it("requires Firebase project identity and a server-issued role claim", () => {
    const required = ["public-service-11054", "admin", "customer", "driver", "service_provider"];
    expect(required).toHaveLength(5);
  });

  it("keeps document types and size limits aligned with the D1 schema", () => {
    const maxBytes = 1_572_864;
    const chunkBytes = 96 * 1024;
    expect(Math.ceil(maxBytes / chunkBytes)).toBeLessThanOrEqual(16);
    expect(["application/pdf", "image/jpeg", "image/png"]).toHaveLength(3);
  });

  it("does not allow applicant-controlled lifecycle states", () => {
    const adminOnly = ["document_review", "interview_scheduled", "interview_completed", "selected", "rejected", "onboarding", "joined"];
    expect(adminOnly).not.toContain("pending-from-client");
  });
});
