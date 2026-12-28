import { describe, expect, it, vi } from "vitest";
import { actorFromVerifiedClaims, canUploadDocument, handle, ownsApplication, readJson, STATUS_TRANSITIONS, validDocumentSignature } from "../src/index";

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

  it("rejects oversized JSON request bodies", async () => {
    const oversized = JSON.stringify({ payload: "x".repeat(33000) });
    const parsed = await readJson(new Request("https://recruitment.test/v1/applications", {
      method: "POST", headers: { "content-type": "application/json" }, body: oversized
    }));
    expect(parsed).toBeNull();
  });

  it("keeps upload chunk sizing within the database's 16-chunk limit", () => {
    const maxBytes = 1_572_864;
    const chunkBytes = 96 * 1024;
    expect(Math.ceil(maxBytes / chunkBytes)).toBe(16);
  });
  it("requires Firebase identity/session claims and rejects unsupported roles", () => {
    const valid = { sub:"user-1", user_id:"user-1", auth_time:100, iat:110, exp:200, role:"driver" };
    expect(actorFromVerifiedClaims(valid,150)).toEqual({ uid:"user-1", role:"driver" });
    expect(actorFromVerifiedClaims({ ...valid, user_id:"other-user" },150)).toBeNull();
    expect(actorFromVerifiedClaims({ ...valid, auth_time:undefined },150)).toBeNull();
    expect(actorFromVerifiedClaims({ ...valid, iat:undefined },150)).toBeNull();
    expect(actorFromVerifiedClaims({ ...valid, exp:undefined },150)).toBeNull();
    expect(actorFromVerifiedClaims({ ...valid, role:"superuser" },150)).toBeNull();
    expect(actorFromVerifiedClaims({ sub:"user-1", role:"customer" },150)).toBeNull();
    expect(actorFromVerifiedClaims({ ...valid, exp:150 },150)).toBeNull();
    expect(actorFromVerifiedClaims({ ...valid, iat:211 },150)).toBeNull();
    expect(actorFromVerifiedClaims({ ...valid, auth_time:211, iat:212 },150)).toBeNull();
    expect(actorFromVerifiedClaims({ ...valid, auth_time:120, iat:110 },150)).toBeNull();
  });

  it("enforces application ownership and company override", () => {
    const app = { applicant_account_id: "applicant-1" };
    expect(ownsApplication({ uid: "applicant-1", role: "customer" }, app)).toBe(true);
    expect(ownsApplication({ uid: "other-user", role: "customer" }, app)).toBe(false);
    expect(ownsApplication({ uid: "company-1", role: "admin" }, app)).toBe(true);
  });

  it("restricts applicant and company document upload categories", () => {
    const app = { applicant_account_id: "applicant-1" };
    const applicant = { uid: "applicant-1", role: "customer" as const };
    const otherApplicant = { uid: "applicant-2", role: "driver" as const };
    const company = { uid: "company-1", role: "admin" as const };
    expect(canUploadDocument(applicant, app, "applicant_cv")).toBe(true);
    expect(canUploadDocument(applicant, app, "offer_letter")).toBe(false);
    expect(canUploadDocument(otherApplicant, app, "identity_proof")).toBe(false);
    expect(canUploadDocument(company, app, "offer_letter")).toBe(true);
    expect(canUploadDocument(company, app, "identity_proof")).toBe(false);
  });

  it("checks file signatures instead of trusting declared MIME types", () => {
    expect(validDocumentSignature(new TextEncoder().encode("%PDF-1.7"), "application/pdf")).toBe(true);
    expect(validDocumentSignature(new Uint8Array([0xff,0xd8,0xff,0xe0]), "image/jpeg")).toBe(true);
    expect(validDocumentSignature(new Uint8Array([137,80,78,71,13,10,26,10]), "image/png")).toBe(true);
    expect(validDocumentSignature(new TextEncoder().encode("not a pdf"), "application/pdf")).toBe(false);
    expect(validDocumentSignature(new TextEncoder().encode("%PDF-1.7"), "image/png")).toBe(false);
  });
});
