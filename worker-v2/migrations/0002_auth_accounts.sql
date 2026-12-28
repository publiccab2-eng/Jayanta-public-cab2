-- Fresh v2 authentication store. This migration is for a new, isolated
-- D1 database only; it must not be applied to the legacy production database.
CREATE TABLE IF NOT EXISTS auth_accounts (
  account_id TEXT PRIMARY KEY NOT NULL,
  phone_e164 TEXT NOT NULL UNIQUE,
  roles_json TEXT NOT NULL,
  password_hash_json TEXT NOT NULL,
  firebase_uid TEXT NOT NULL UNIQUE,
  auth_version INTEGER NOT NULL DEFAULT 1 CHECK (auth_version >= 1),
  account_path TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'disabled', 'deletion_pending')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (length(phone_e164) BETWEEN 9 AND 16),
  CHECK (length(account_id) BETWEEN 1 AND 128),
  CHECK (length(firebase_uid) BETWEEN 1 AND 128),
  CHECK (length(account_path) BETWEEN 1 AND 512)
);

CREATE INDEX IF NOT EXISTS idx_auth_accounts_status
  ON auth_accounts(status);
