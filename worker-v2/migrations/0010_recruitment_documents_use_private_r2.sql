-- Remove the oversized single-row encrypted document BLOB columns.
-- Private document bytes are stored as bounded AES-GCM encrypted chunks in recruitment_document_chunks.
ALTER TABLE recruitment_documents DROP COLUMN encrypted_content;
ALTER TABLE recruitment_documents DROP COLUMN encryption_version;
