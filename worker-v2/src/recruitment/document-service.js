const MAX_BYTES = 1572864;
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
function bytesToHex(bytes) {
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join("");
}
function decodeKey(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(value)) {
    throw new Error("DOCUMENT_ENCRYPTION_NOT_CONFIGURED");
  }
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/") + "=";
  const raw = atob(normalized);
  const bytes = Uint8Array.from(raw, c => c.charCodeAt(0));
  if (bytes.byteLength !== 32) throw new Error("DOCUMENT_ENCRYPTION_NOT_CONFIGURED");
  return bytes;
}
async function encryptionKey(value) {
  return crypto.subtle.importKey("raw", decodeKey(value), "AES-GCM", false, ["encrypt", "decrypt"]);
}
function aad(applicationId, documentId, kind, ownerAccountId) {
  return new TextEncoder().encode([applicationId, documentId, kind, ownerAccountId].join("|"));
}

export function createRecruitmentDocumentService({ db, bucket, encryptionSecret }) {
  if (!db || typeof db.prepare !== "function" || !bucket ||
      typeof bucket.put !== "function" || typeof bucket.get !== "function" ||
      typeof bucket.delete !== "function") {
    throw new Error("Recruitment document storage dependencies are incomplete");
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
        !(body instanceof Uint8Array) || body.byteLength < 1 || body.byteLength > MAX_BYTES) {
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
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encrypted = new Uint8Array(await crypto.subtle.encrypt({
      name: "AES-GCM", iv, additionalData: aad(applicationId, documentId, kind,
        application.applicant_account_id)
    }, key, body));
    const digest = bytesToHex(await crypto.subtle.digest("SHA-256", body));
    const storageKey = "recruitment/" + applicationId + "/" + documentId;
    const packed = new Uint8Array(iv.byteLength + encrypted.byteLength);
    packed.set(iv, 0); packed.set(encrypted, iv.byteLength);

    await bucket.put(storageKey, packed, {
      httpMetadata: { contentType: "application/octet-stream", cacheControl: "private, no-store" },
      customMetadata: { encryption: "AES-256-GCM", version: "1" }
    });
    try {
      await db.batch([
        db.prepare(`
          INSERT INTO recruitment_documents
            (document_id, application_id, owner_account_id, storage_key, document_kind,
             original_filename, content_type, byte_size, sha256_hex,
             uploaded_by_account_id, uploader_role)
          VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
        `).bind(documentId, applicationId, application.applicant_account_id, storageKey,
          kind, name, contentType, body.byteLength, digest, principal.accountId, principal.role),
        db.prepare(`
          INSERT INTO recruitment_audit_log
            (audit_id, application_id, actor_account_id, actor_role, action, target_type, target_id, details_json)
          VALUES (?1, ?2, ?3, ?4, 'document_uploaded', 'document', ?5, ?6)
        `).bind(makeId(), applicationId, principal.accountId, principal.role, documentId,
          JSON.stringify({ kind, bytes: body.byteLength }))
      ]);
    } catch (error) {
      await bucket.delete(storageKey);
      throw error;
    }
    return { documentId, kind, filename: name, contentType, byteSize: body.byteLength };
  }

  async function download({ token, authenticate, roleResourceLinks, applicationId, documentId }) {
    if (!ID.test(applicationId) || !ID.test(documentId)) throw new Error("INVALID_DOCUMENT");
    const { principal } = await access(token, authenticate, roleResourceLinks, applicationId);
    const row = await db.prepare(`
      SELECT document_id, owner_account_id, storage_key, document_kind,
             original_filename, content_type, byte_size
        FROM recruitment_documents
       WHERE document_id = ?1 AND application_id = ?2 AND deleted_at IS NULL
    `).bind(documentId, applicationId).first();
    if (!row) throw new Error("DOCUMENT_NOT_FOUND");
    const link = await roleResourceLinks.findActiveLinkForPrincipal(principal);
    const isAdmin = principal.role === "admin" && link?.resourceId === "admin-root";
    if (!isAdmin && row.owner_account_id !== principal.accountId) throw new Error("FORBIDDEN");
    const object = await bucket.get(row.storage_key);
    if (!object) throw new Error("DOCUMENT_NOT_FOUND");
    const packed = new Uint8Array(await object.arrayBuffer());
    if (packed.byteLength < 29 || packed.byteLength > MAX_BYTES + 64) {
      throw new Error("DOCUMENT_CORRUPT");
    }
    const key = await encryptionKey(encryptionSecret);
    const plain = await crypto.subtle.decrypt({
      name: "AES-GCM", iv: packed.slice(0, 12),
      additionalData: aad(applicationId, documentId, row.document_kind, row.owner_account_id)
    }, key, packed.slice(12));
    return { bytes: new Uint8Array(plain), filename: row.original_filename,
      contentType: row.content_type, byteSize: row.byte_size };
  }

  async function deleteProof({ token, authenticate, roleResourceLinks, applicationId, documentId }) {
    if (!ID.test(applicationId) || !ID.test(documentId)) throw new Error("INVALID_DOCUMENT");
    const { principal, isAdmin } = await access(token, authenticate, roleResourceLinks, applicationId);
    if (!isAdmin) throw new Error("FORBIDDEN");
    const row = await db.prepare(`
      SELECT storage_key FROM recruitment_documents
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
      `).bind(makeId(), applicationId, principal.accountId, documentId, now)
    ]);
    if (Number(results?.[0]?.meta?.changes) !== 1) throw new Error("DOCUMENT_CONFLICT");
    await bucket.delete(row.storage_key);
    return { documentId, deleted: true };
  }

  return Object.freeze({ upload, download, deleteProof });
}
