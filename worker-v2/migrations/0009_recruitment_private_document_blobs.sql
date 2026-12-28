-- Free-tier private document storage in the isolated Recruitment D1 database.
-- Document bytes are encrypted by the Worker before binding and decrypted only
-- after account/role authorization. No public object URL or client-controlled key.
ALTER TABLE recruitment_documents
  ADD COLUMN encrypted_content BLOB;

ALTER TABLE recruitment_documents
  ADD COLUMN encryption_version INTEGER NOT NULL DEFAULT 1
  CHECK (encryption_version = 1);

-- A document row without encrypted bytes is not downloadable. The Worker must
-- insert metadata and encrypted_content together in one D1 statement.
CREATE INDEX IF NOT EXISTS idx_recruitment_documents_active
  ON recruitment_documents(application_id, owner_account_id)
  WHERE deleted_at IS NULL;
