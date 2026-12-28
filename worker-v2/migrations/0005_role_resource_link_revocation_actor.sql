-- Preserve who revoked a role-resource link for auditability.
-- Existing revoked links remain valid history; actor is unknown for older rows.
ALTER TABLE auth_role_resource_links
  ADD COLUMN revoked_by TEXT
  CHECK (revoked_by IS NULL OR length(revoked_by) BETWEEN 1 AND 256);
