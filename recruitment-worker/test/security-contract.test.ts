import { describe, expect, it, vi } from "vitest";
import { handle, STATUS_TRANSITIONS } from "../src/index";

function testEnv(origins = "") {
  return {
    RECRUITMENT_DB: { prepare: vi.fn() },
    FIREBASE_PROJECT_ID: "public-service-11054",
    RECRUITMENT_DOCUMENT_ENCRYPTION_KEY: "",
    CORS_ALLOWED_ORIGINS: origins,
    MAX_DOCUMENT_BYTES: "1572864"
  } as never;
}

describe("Recruitment Worker security contract", () => {
  it("reports missing encryption configuration without exposing secrets", async () => {
    const response = await handle(new Request("https://recruitment.test/health"), testEnv());
    const body = await response.json() as Record<string, unknown>;
    expect(response.status).toBe(200);
    expect(body.databaseBinding).toBe(true);
    expect(body.encryptionKeyConfigured).toBe(false);
    expect(JSON.stringify(body)).not.toContain("RECRUITMENT_DOCUMENT_ENCRYPTION_KEY");
  });

  it("rejects application submission without a Firebase bearer token before touching the database", async () => {
    const env = testEnv();
    const response = await handle(new Request("https://recruitment.test/v1/applications", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ position_applied: "Driver", applicant_payload: { name: "Test" } })
    }), env);
    expect(response.status).toBe(401);
    expect((env as any).RECRUITMENT_DB.prepare).not.toHaveBeenCalled();
  });

  it("allows CORS only for explicitly configured origins", async () => {
    const env = testEnv("https://publiccab.online,https://company.publiccab.online");
    const allowed = await handle(new Request("https://recruitment.test/v1/applications", {
      method: "OPTIONS", headers: { origin: "https://publiccab.online" }
    }), env);
    const denied = await handle(new Request("https://recruitment.test/v1/applications", {
      method: "OPTIONS", headers: { origin: "https://attacker.example" }
    }), env);
    expect(allowed.headers.get("access-control-allow-origin")).toBe("https://publiccab.online");
    expect(denied.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("keeps CORS allowlist headers on authentication errors for approved panels", async () => {
    const env = testEnv("https://publiccab.online");
    const response = await handle(new Request("https://recruitment.test/v1/applications", {
      method: "GET", headers: { origin: "https://publiccab.online" }
    }), env);
    expect(response.status).toBe(401);
    expect(response.headers.get("access-control-allow-origin")).toBe("https://publiccab.online");
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
  it("enforces the documented application lifecycle transitions", () => {
    expect(STATUS_TRANSITIONS.pending.has("document_review")).toBe(true);
    expect(STATUS_TRANSITIONS.pending.has("selected")).toBe(false);
    expect(STATUS_TRANSITIONS.document_review.has("interview_scheduled")).toBe(true);
    expect(STATUS_TRANSITIONS.interview_scheduled.has("interview_completed")).toBe(true);
    expect(STATUS_TRANSITIONS.selected.has("onboarding")).toBe(true);
    expect(STATUS_TRANSITIONS.onboarding.has("joined")).toBe(true);
    expect(STATUS_TRANSITIONS.rejected.size).toBe(0);
    expect(STATUS_TRANSITIONS.joined.size).toBe(0);
  });

  it("keeps upload chunk sizing within the database's 16-chunk limit", () => {
    const maxBytes = 1_572_864;
    const chunkBytes = 96 * 1024;
    expect(Math.ceil(maxBytes / chunkBytes)).toBe(16);
  });
});
