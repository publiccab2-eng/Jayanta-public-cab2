-- New isolated authentication registry. Never copy plaintext passwords from legacy
-- Realtime Database records into this table. Provision only after verified user
-- enrollment/reset through the new server-side authentication workflow.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS auth_accounts (
  account_id TEXT PRIMARY KEY NOT NULL,
  phone_e164 TEXT NOT NULL UNIQUE CHECK (length(phone_e164) BETWEEN 8 AND 16),
  role TEXT NOT NULL CHECK (role IN ('company','customer','driver','service_provider')),
  password_hash TEXT NOT NULL CHECK (length(password_hash) = 128),
  password_salt TEXT NOT NULL CHECK (length(password_salt) = 32),
  password_iterations INTEGER NOT NULL DEFAULT 310000 CHECK (password_iterations >= 310000),
  account_status TEXT NOT NULL DEFAULT 'active' CHECK (account_status IN ('pending','active','suspended','blocked','disabled')),
  failed_login_count INTEGER NOT NULL DEFAULT 0 CHECK (failed_login_count >= 0),
  locked_until TEXT,
  password_changed_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE TABLE IF NOT EXISTS auth_login_events (
  event_id TEXT PRIMARY KEY NOT NULL,
  phone_fingerprint TEXT NOT NULL CHECK (length(phone_fingerprint) = 64),
  outcome TEXT NOT NULL CHECK (outcome IN ('success','invalid_credentials','locked','disabled','rate_limited')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE INDEX IF NOT EXISTS idx_auth_login_events_fingerprint_time
  ON auth_login_events(phone_fingerprint, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_auth_accounts_status
  ON auth_accounts(account_status, role);
