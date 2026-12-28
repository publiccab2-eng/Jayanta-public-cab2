-- Chunked encrypted private document bytes in the dedicated Recruitment D1.
-- Each encrypted chunk remains far below D1's per-row size limit.
CREATE TABLE IF NOT EXISTS recruitment_document_chunks (
  document_id TEXT NOT NULL
    REFERENCES recruitment_documents(document_id) ON DELETE RESTRICT,
  chunk_index INTEGER NOT NULL CHECK (chunk_index BETWEEN 0 AND 15),
  iv BLOB NOT NULL CHECK (length(iv) = 12),
  encrypted_bytes BLOB NOT NULL CHECK (length(encrypted_bytes) BETWEEN 1 AND 196624),
  PRIMARY KEY (document_id, chunk_index)
);
CREATE INDEX IF NOT EXISTS idx_recruitment_document_chunks_document
  ON recruitment_document_chunks(document_id, chunk_index);
