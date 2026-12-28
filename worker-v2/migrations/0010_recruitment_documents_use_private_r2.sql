-- Move recruitment document bytes out of D1 rows.
-- Cloudflare D1 row-size limits make a 1.5 MiB document BLOB unsuitable.
-- Store only encrypted objects in a private R2 bucket; keep metadata in D1.
ALTER TABLE recruitment_documents DROP COLUMN encrypted_content;
ALTER TABLE recruitment_documents DROP COLUMN encryption_version;
