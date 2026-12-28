const MAX_BYTES = 1572864;
const CHUNK_BYTES = 192 * 1024;
const APPLICANT_ROLES = new Set(["customer", "driver", "service_provider"]);
const APPLICANT_KINDS = new Set([
  "applicant_cv", "applicant_photo", "identity_proof", "address_proof",
  "education_proof", "experience_proof", "other_applicant_document"
]);
const ADMIN_KINDS = new Set(["offer_letter", "joining_letter", "company_document"]);
const TYPES = new Set(["application/pdf", "image/jpeg", "image/png"]);
const ID = /^[A-Za-z0-9_-]{12,80}$/;

function makeId() { return crypto.randomUUID().replace(/-/g, ""); }
function safeFilename(value) {
  if (typeof value !== "string") return null;
  const name = value.normalize("NFKC").replace(/[\\/\\r\\n\\0]/g, "_").trim();
  return name && name.length <= 255 ? name : null;
}
function matchesFileSignature(type, bytes) {
  if (!(bytes instanceof Uint8Array)) return false;
  if (type === "application/pdf") {
    return bytes.byteLength >= 5 && bytes[0] === 0x25 && bytes[1] === 0x50 &&
      bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d;
  }
  if (type === "image/jpeg") {
    return bytes.byteLength >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (type === "image/png") {
    return bytes.byteLength >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 &&
      bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d &&
      bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a;
  }
  return false;
}
function bytesToHex(bytes) {
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join("");
}
function decodeKey(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(value)) {
    throw new Error("DOCUMENT_ENCRYPTION_NOT_CONFIGURED");
  }
  const raw = atob(value.replace(/-/g, "+").replace(/_/g, "/") + "=");
  const bytes = Uint8Array.from(raw, c => c.charCodeAt(0));
  if (bytes.byteLength !== 32) throw new Error("DOCUMENT_ENCRYPTION_NOT_CONFIGURED");
  return bytes;
}
async function encryptionKey(value) {
  return crypto.subtle.importKey("raw", decodeKey(value), "AES-GCM", false, ["encrypt", "decrypt"]);
}
function aad(applicationId, documentId, kind, ownerAccountId, chunkIndex) {
  return new TextEncoder().encode(
    [applicationId, documentId, kind, ownerAccountId, String(chunkIndex)].join("|")
  );
}

export function createRecruitmentDocumentService({ db, encryptionSecret }) {
  if (!db || typeof db.prepare !== "function") {
    throw new Error("Recruitment document database dependency is incomplete");
  }

  async function access(token, authenticate, roleResourceLinks, applicationId) {
    const principal = await authenticate(token);
    const link = await roleResourceLinks.findActiveLinkForPrincipal(principal);
    if (!link || link.status !== "active" || link.accountId !== principal.accountId ||
        link.role !== principal.role || !link.resourceId) throw new Error("FORBIDDEN");
    const application = await db.prepare(`
      SELECT application_id, applicant_account_id, applicant_role
        FROM recruitment_applications WHERE application_id = ?1
    `).bind(applicationId).first();
    if (!application) throw new Error("APPLICATION_NOT_FOUND");
    const isAdmin = principal.role === "admin" && link.resourceId === "admin-root";
    const isOwner = APPLICANT_ROLES.has(principal.role) &&
      application.applicant_account_id === principal.accountId &&
      application.applicant_role === principal.role;
    if (!isAdmin && !isOwner) throw new Error("FORBIDDEN");
    return { principal, isAdmin, application };
  }

  async function upload({ token, authenticate, roleResourceLinks, applicationId,
    kind, filename, contentType, body }) {
    if (!ID.test(applicationId) || !TYPES.has(contentType) ||
        !(body instanceof Uint8Array) || body.byteLength < 1 || body.byteLength > MAX_BYTES ||
        !matchesFileSignature(contentType, body)) {
      throw new Error("INVALID_DOCUMENT");
    }
    const name = safeFilename(filename);
    if (!name) throw new Error("INVALID_DOCUMENT");
    const { principal, isAdmin, application } =
      await access(token, authenticate, roleResourceLinks, applicationId);
    if ((isAdmin && !ADMIN_KINDS.has(kind)) ||
        (!isAdmin && !APPLICANT_KINDS.has(kind))) throw new Error("FORBIDDEN");

    const key = await encryptionKey(encryptionSecret);
    const documentId = makeId();
    const digest = bytesToHex(await crypto.subtle.digest("SHA-256", body));
    const statements = [db.prepare(`
      INSERT INTO recruitment_documents
        (document_id, application_id, owner_account_id, storage_key, document_kind,
         original_filename, content_type, byte_size, sha256_hex,
         uploaded_by_account_id, uploader_role)
      VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
    `).bind(documentId, applicationId, application.applicant_account_id,
      "d1-chunks:" + documentId, kind, name, contentType, body.byteLength,
      digest, principal.accountId, principal.role)];

    for (let offset = 0, index = 0; offset < body.byteLength; offset += CHUNK_BYTES, index++) {
      const plainChunk = body.slice(offset, Math.min(offset + CHUNK_BYTES, body.byteLength));
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const encrypted = new Uint8Array(await crypto.subtle.encrypt({
        name: "AES-GCM", iv,
        additionalData: aad(applicationId, documentId, kind,
          application.applicant_account_id, index)
      }, key, plainChunk));
      statements.push(db.prepare(`
        INSERT INTO recruitment_document_chunks
          (document_id, chunk_index, iv, encrypted_bytes)
        VALUES (?1, ?2, ?3, ?4)
      `).bind(documentId, index, iv, encrypted));
    }
    statements.push(db.prepare(`
      INSERT INTO recruitment_audit_log
        (audit_id, application_id, actor_account_id, actor_role, action, target_type, target_id, details_json)
      VALUES (?1, ?2, ?3, ?4, 'document_uploaded', 'document', ?5, ?6)
    `).bind(makeId(), applicationId, principal.accountId, principal.role,
      documentId, JSON.stringify({ kind, bytes: body.byteLength })));
    await db.batch(statements);
    return { documentId, kind, filename: name, contentType, byteSize: body.byteLength };
  }

  async function list({ token, authenticate, roleResourceLinks, applicationId }) {
    if (!ID.test(applicationId)) throw new Error("INVALID_DOCUMENT");
    const { principal, isAdmin } = await access(token, authenticate, roleResourceLinks, applicationId);
    const result = await db.prepare(`
      SELECT document_id, owner_account_id, document_kind, original_filename, content_type,
             byte_size, uploaded_by_account_id, uploader_role, created_at
        FROM recruitment_documents
       WHERE application_id = ?1 AND deleted_at IS NULL
       ORDER BY created_at DESC LIMIT 100
    `).bind(applicationId).all();
    return (result.results || []).filter(row =>
      isAdmin || row.owner_account_id === principal.accountId
    ).map(row => ({
      documentId: row.document_id, kind: row.document_kind, filename: row.original_filename,
      contentType: row.content_type, byteSize: row.byte_size,
      uploadedByRole: row.uploader_role, createdAt: row.created_at
    }));
  }

  async function download({ token, authenticate, roleResourceLinks, applicationId, documentId }) {
    if (!ID.test(applicationId) || !ID.test(documentId)) throw new Error("INVALID_DOCUMENT");
    const { principal } = await access(token, authenticate, roleResourceLinks, applicationId);
    const row = await db.prepare(`
      SELECT document_id, owner_account_id, document_kind,
             original_filename, content_type, byte_size, sha256_hex
        FROM recruitment_documents
       WHERE document_id = ?1 AND application_id = ?2 AND deleted_at IS NULL
    `).bind(documentId, applicationId).first();
    if (!row) throw new Error("DOCUMENT_NOT_FOUND");
    const link = await roleResourceLinks.findActiveLinkForPrincipal(principal);
    const isAdmin = principal.role === "admin" && link?.resourceId === "admin-root";
    if (!isAdmin && row.owner_account_id !== principal.accountId) throw new Error("FORBIDDEN");

    const result = await db.prepare(`
      SELECT chunk_index, iv, encrypted_bytes
        FROM recruitment_document_chunks WHERE document_id = ?1
       ORDER BY chunk_index ASC
    `).bind(documentId).all();
    const chunks = result.results || [];
    if (!chunks.length || chunks.length > 8 ||
        chunks.some((part, index) => part.chunk_index !== index)) {
      throw new Error("DOCUMENT_CORRUPT");
    }
    const key = await encryptionKey(encryptionSecret);
    const plainChunks = [];
    let total = 0;
    for (const part of chunks) {
      const plain = new Uint8Array(await crypto.subtle.decrypt({
        name: "AES-GCM", iv: part.iv,
        additionalData: aad(applicationId, documentId, row.document_kind,
          row.owner_account_id, part.chunk_index)
      }, key, part.encrypted_bytes));
      total += plain.byteLength;
      if (total > MAX_BYTES) throw new Error("DOCUMENT_CORRUPT");
      plainChunks.push(plain);
    }
    if (total !== row.byte_size) throw new Error("DOCUMENT_CORRUPT");
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of plainChunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    const digest = bytesToHex(await crypto.subtle.digest("SHA-256", bytes));
    if (digest !== row.sha256_hex) throw new Error("DOCUMENT_CORRUPT");
    return { bytes, filename: row.original_filename,
      contentType: row.content_type, byteSize: row.byte_size };
  }

  async function deleteProof({ token, authenticate, roleResourceLinks, applicationId, documentId }) {
    if (!ID.test(applicationId) || !ID.test(documentId)) throw new Error("INVALID_DOCUMENT");
    const { principal, isAdmin } = await access(token, authenticate, roleResourceLinks, applicationId);
    if (!isAdmin) throw new Error("FORBIDDEN");
    const row = await db.prepare(`
      SELECT document_id FROM recruitment_documents
       WHERE document_id = ?1 AND application_id = ?2 AND deleted_at IS NULL
    `).bind(documentId, applicationId).first();
    if (!row) throw new Error("DOCUMENT_NOT_FOUND");
    const now = new Date().toISOString();
    const results = await db.batch([
      db.prepare(`
        UPDATE recruitment_documents SET deleted_at = ?3, deleted_by_account_id = ?4
         WHERE document_id = ?1 AND application_id = ?2 AND deleted_at IS NULL
      `).bind(documentId, applicationId, now, principal.accountId),
      db.prepare(`
        INSERT INTO recruitment_audit_log
          (audit_id, application_id, actor_account_id, actor_role, action, target_type, target_id, details_json)
        SELECT ?1, ?2, ?3, 'admin', 'document_proof_deleted', 'document', ?4, '{}'
         WHERE EXISTS (SELECT 1 FROM recruitment_documents
          WHERE document_id = ?4 AND application_id = ?2 AND deleted_at = ?5)
      `).bind(makeId(), applicationId, principal.accountId, documentId, now),
      db.prepare(`
        DELETE FROM recruitment_document_chunks
         WHERE document_id = ?1
           AND EXISTS (
             SELECT 1 FROM recruitment_documents
              WHERE document_id = ?1 AND application_id = ?2 AND deleted_at = ?3
           )
      `).bind(documentId, applicationId, now)
    ]);
    if (Number(results?.[0]?.meta?.changes) !== 1) throw new Error("DOCUMENT_CONFLICT");
    return { documentId, deleted: true };
  }

  return Object.freeze({ upload, list, download, deleteProof });
}
