-- Replace table-level uniqueness with active-link-only uniqueness.
-- Revoked rows remain as audit history and a fresh active link can be provisioned.
PRAGMA foreign_keys = ON;

CREATE TABLE auth_role_resource_links_next (
  link_id TEXT PRIMARY KEY NOT NULL,
  account_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('customer', 'driver', 'service_provider')),
  resource_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'revoked')),
  provisioned_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  FOREIGN KEY (account_id) REFERENCES auth_accounts(account_id)
    ON UPDATE RESTRICT ON DELETE RESTRICT,
  CHECK (length(link_id) BETWEEN 1 AND 128),
  CHECK (length(account_id) BETWEEN 1 AND 128),
  CHECK (length(resource_id) BETWEEN 1 AND 256),
  CHECK (length(provisioned_by) BETWEEN 1 AND 128)
);

INSERT INTO auth_role_resource_links_next
  (link_id, account_id, role, resource_id, status, provisioned_by, created_at, updated_at)
SELECT link_id, account_id, role, resource_id, status, provisioned_by, created_at, updated_at
  FROM auth_role_resource_links;

DROP TABLE auth_role_resource_links;
ALTER TABLE auth_role_resource_links_next RENAME TO auth_role_resource_links;

CREATE UNIQUE INDEX idx_auth_role_resource_links_active_account_role
  ON auth_role_resource_links(account_id, role) WHERE status = 'active';
CREATE UNIQUE INDEX idx_auth_role_resource_links_active_role_resource
  ON auth_role_resource_links(role, resource_id) WHERE status = 'active';
CREATE INDEX idx_auth_role_resource_links_account_status
  ON auth_role_resource_links(account_id, status);
CREATE INDEX idx_auth_role_resource_links_role_status
  ON auth_role_resource_links(role, status);
