import test from "node:test";
import assert from "node:assert/strict";
import { createRecruitmentDocumentService } from "../src/recruitment/document-service.js";

const appId = "application_123456";
const owner = { accountId: "owner-123", role: "customer", roles: ["customer"] };
const admin = { accountId: "admin-123", role: "admin", roles: ["admin"] };
const key = Buffer.alloc(32, 7).toString("base64url");

function fixture({ principal = owner, ownerId = "owner-123", ownerRole = "customer" } = {}) {
  const objects = new Map();
  const db = {
    prepare(sql) {
      return {
        bind(...args) {
          return {
            async first() {
              if (sql.includes("FROM recruitment_applications")) return {
                application_id: appId, applicant_account_id: ownerId, applicant_role: ownerRole
              };
              if (sql.includes("FROM recruitment_documents")) return {
                document_id: args[0], owner_account_id: ownerId,
                storage_key: "recruitment/" + appId + "/" + args[0],
                document_kind: "applicant_cv", original_filename: "cv.pdf",
                content_type: "application/pdf", byte_size: 5
              };
              return null;
            },
            async run() { return { meta: { changes: 1 } }; }
          };
        },
        async batch() { return [{ meta: { changes: 1 } }, { meta: { changes: 1 } }]; }
      };
    },
    async batch() { return [{ meta: { changes: 1 } }, { meta: { changes: 1 } }]; }
  };
  const bucket = {
    async put(name, value) { objects.set(name, new Uint8Array(value)); },
    async get(name) {
      const value = objects.get(name);
      return value ? { async arrayBuffer() {
        return value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength);
      } } : null;
    },
    async delete(name) { objects.delete(name); }
  };
  const authenticate = async () => principal;
  const roleResourceLinks = { findActiveLinkForPrincipal: async p => ({
    status: "active", accountId: p.accountId, role: p.role,
    resourceId: p.role === "admin" ? "admin-root" : "customer-123"
  }) };
  return { service: createRecruitmentDocumentService({ db, bucket, encryptionSecret: key }),
    objects, authenticate, roleResourceLinks };
}

test("private upload encrypts document bytes in R2 and authorized owner can download", async () => {
  const f = fixture();
  const plain = new TextEncoder().encode("%PDF-");
  const uploaded = await f.service.upload({
    token: "test", authenticate: f.authenticate, roleResourceLinks: f.roleResourceLinks,
    applicationId: appId, kind: "applicant_cv", filename: "cv.pdf",
    contentType: "application/pdf", body: plain
  });
  const stored = [...f.objects.values()][0];
  assert.ok(stored);
  assert.notDeepEqual([...stored], [...plain]);
  const downloaded = await f.service.download({
    token: "test", authenticate: f.authenticate, roleResourceLinks: f.roleResourceLinks,
    applicationId: appId, documentId: uploaded.documentId
  });
  assert.deepEqual([...downloaded.bytes], [...plain]);
  assert.equal(downloaded.filename, "cv.pdf");
});

test("document upload rejects unsupported types and oversized files", async () => {
  const f = fixture();
  await assert.rejects(f.service.upload({
    token: "test", authenticate: f.authenticate, roleResourceLinks: f.roleResourceLinks,
    applicationId: appId, kind: "applicant_cv", filename: "cv.exe",
    contentType: "application/octet-stream", body: new Uint8Array([1])
  }), /INVALID_DOCUMENT/);
  await assert.rejects(f.service.upload({
    token: "test", authenticate: f.authenticate, roleResourceLinks: f.roleResourceLinks,
    applicationId: appId, kind: "applicant_cv", filename: "cv.pdf",
    contentType: "application/pdf", body: new Uint8Array(1572865)
  }), /INVALID_DOCUMENT/);
});

test("applicant cannot upload company-issued documents", async () => {
  const f = fixture();
  await assert.rejects(f.service.upload({
    token: "test", authenticate: f.authenticate, roleResourceLinks: f.roleResourceLinks,
    applicationId: appId, kind: "offer_letter", filename: "offer.pdf",
    contentType: "application/pdf", body: new Uint8Array([1])
  }), /FORBIDDEN/);
});

test("another applicant cannot access a document in a different application", async () => {
  const f = fixture({ principal: { ...owner, accountId: "attacker-123" } });
  await assert.rejects(f.service.download({
    token: "test", authenticate: f.authenticate, roleResourceLinks: f.roleResourceLinks,
    applicationId: appId, documentId: "document_123456"
  }), /FORBIDDEN/);
});

test("Admin can upload only company-issued documents", async () => {
  const f = fixture({ principal: admin });
  await assert.rejects(f.service.upload({
    token: "test", authenticate: f.authenticate, roleResourceLinks: f.roleResourceLinks,
    applicationId: appId, kind: "identity_proof", filename: "id.pdf",
    contentType: "application/pdf", body: new Uint8Array([1])
  }), /FORBIDDEN/);
});
