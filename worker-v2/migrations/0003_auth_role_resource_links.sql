-- Fresh API v2 identity links only. No automatic backfill from any existing database.
-- A link is created only by a trusted provisioning workflow after verifying
-- the newly created resource and the authenticated account in the fresh system.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS auth_role_resource_links (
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
  UNIQUE (account_id, role),
  UNIQUE (role, resource_id),
  CHECK (length(link_id) BETWEEN 1 AND 128),
  CHECK (length(account_id) BETWEEN 1 AND 128),
  CHECK (length(resource_id) BETWEEN 1 AND 256),
  CHECK (length(provisioned_by) BETWEEN 1 AND 128)
);

CREATE INDEX IF NOT EXISTS idx_auth_role_resource_links_account_status
  ON auth_role_resource_links(account_id, status);

CREATE INDEX IF NOT EXISTS idx_auth_role_resource_links_role_status
  ON auth_role_resource_links(role, status);
