import test from "node:test";
import assert from "node:assert/strict";
import { createRecruitmentDocumentService } from "../src/recruitment/document-service.js";

const appId = "application_123456";
const owner = { accountId: "owner-123", role: "customer", roles: ["customer"] };
const admin = { accountId: "admin-123", role: "admin", roles: ["admin"] };
const key = Buffer.alloc(32, 7).toString("base64url");

function fixture({ principal = owner, ownerId = "owner-123", ownerRole = "customer" } = {}) {
  const documents = new Map();
  const chunks = new Map();
  const db = {
    prepare(sql) {
      return {
        sql, args: [],
        bind(...args) {
          const statement = this;
          statement.args = args;
          return {
            sql, args,
            async first() {
              if (sql.includes("FROM recruitment_applications")) return {
                application_id: appId, applicant_account_id: ownerId, applicant_role: ownerRole
              };
              if (sql.includes("FROM recruitment_documents")) {
                const doc = documents.get(args[0]);
                return doc && doc.applicationId === args[1] && !doc.deleted ? doc.row : null;
              }
              return null;
            },
            async all() {
              return { results: (chunks.get(args[0]) || []).map((part, index) => ({
                chunk_index: index, iv: part.iv, encrypted_bytes: part.encrypted
              })) };
            },
            async run() { return { meta: { changes: 1 } }; }
          };
        }
      };
    },
    async batch(statements) {
      for (const statement of statements) {
        const [a,b,c,d,e,f,g,h,i,j,k] = statement.args;
        if (statement.sql.includes("INSERT INTO recruitment_documents")) {
          documents.set(a, { applicationId: b, deleted: false, row: {
            document_id: a, owner_account_id: c, document_kind: e,
            original_filename: f, content_type: g, byte_size: h, sha256_hex: i
          } });
        } else if (statement.sql.includes("INSERT INTO recruitment_document_chunks")) {
          const list = chunks.get(a) || [];
          list[b] = { iv: c, encrypted: d };
          chunks.set(a, list);
        } else if (statement.sql.includes("UPDATE recruitment_documents")) {
          const doc = documents.get(a);
          if (doc) doc.deleted = true;
        } else if (statement.sql.includes("DELETE FROM recruitment_document_chunks")) {
          chunks.delete(a);
        }
      }
      return statements.map(() => ({ meta: { changes: 1 } }));
    }
  };
  const authenticate = async () => principal;
  const roleResourceLinks = { findActiveLinkForPrincipal: async p => ({
    status: "active", accountId: p.accountId, role: p.role,
    resourceId: p.role === "admin" ? "admin-root" : "customer-123"
  }) };
  return { service: createRecruitmentDocumentService({ db, encryptionSecret: key }),
    documents, chunks, authenticate, roleResourceLinks };
}

test("private upload encrypts document bytes in D1 chunks and owner can download", async () => {
  const f = fixture();
  const plain = new TextEncoder().encode("%PDF-");
  const uploaded = await f.service.upload({
    token: "test", authenticate: f.authenticate, roleResourceLinks: f.roleResourceLinks,
    applicationId: appId, kind: "applicant_cv", filename: "cv.pdf",
    contentType: "application/pdf", body: plain
  });
  const stored = f.chunks.get(uploaded.documentId)[0].encrypted;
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

test("document MIME type must match the actual file signature", async () => {
  const f = fixture();
  await assert.rejects(f.service.upload({
    token: "test", authenticate: f.authenticate, roleResourceLinks: f.roleResourceLinks,
    applicationId: appId, kind: "applicant_cv", filename: "fake.pdf",
    contentType: "application/pdf", body: new Uint8Array([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a])
  }), /INVALID_DOCUMENT/);
});

test("applicant cannot upload company-issued documents", async () => {
  const f = fixture();
  await assert.rejects(f.service.upload({
    token: "test", authenticate: f.authenticate, roleResourceLinks: f.roleResourceLinks,
    applicationId: appId, kind: "offer_letter", filename: "offer.pdf",
    contentType: "application/pdf", body: new TextEncoder().encode("%PDF-")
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
    contentType: "application/pdf", body: new TextEncoder().encode("%PDF-")
  }), /FORBIDDEN/);
});
