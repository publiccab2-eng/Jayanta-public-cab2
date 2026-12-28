-- Recruitment business data for the fresh Public Cab v2 backend.
-- Apply only to a dedicated RECRUITMENT_DB D1 database after provisioning.
-- Never apply this migration to AUTH_DB or any legacy database.
-- Private document bytes are encrypted and stored in bounded D1 chunks; this schema stores metadata.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS recruitment_applications (
  application_id TEXT PRIMARY KEY NOT NULL,
  applicant_account_id TEXT NOT NULL,
  applicant_role TEXT NOT NULL
    CHECK (applicant_role IN ('customer', 'driver', 'service_provider')),
  position_applied TEXT NOT NULL CHECK (length(position_applied) BETWEEN 1 AND 160),
  applicant_payload_json TEXT NOT NULL CHECK (json_valid(applicant_payload_json)),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN (
      'pending', 'document_review', 'interview_scheduled',
      'interview_completed', 'selected', 'rejected', 'onboarding', 'joined'
    )),
  submitted_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  closed_at TEXT,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0)
);

CREATE INDEX IF NOT EXISTS idx_recruitment_applications_owner
  ON recruitment_applications(applicant_account_id, submitted_at DESC);
CREATE INDEX IF NOT EXISTS idx_recruitment_applications_status
  ON recruitment_applications(status, submitted_at DESC);

CREATE TABLE IF NOT EXISTS recruitment_status_events (
  event_id TEXT PRIMARY KEY NOT NULL,
  application_id TEXT NOT NULL
    REFERENCES recruitment_applications(application_id) ON DELETE RESTRICT,
  from_status TEXT,
  to_status TEXT NOT NULL
    CHECK (to_status IN (
      'pending', 'document_review', 'interview_scheduled',
      'interview_completed', 'selected', 'rejected', 'onboarding', 'joined'
    )),
  actor_account_id TEXT NOT NULL,
  actor_role TEXT NOT NULL CHECK (actor_role = 'admin'),
  note TEXT CHECK (note IS NULL OR length(note) <= 2000),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_recruitment_status_events_application
  ON recruitment_status_events(application_id, created_at);

CREATE TABLE IF NOT EXISTS recruitment_interviews (
  interview_id TEXT PRIMARY KEY NOT NULL,
  application_id TEXT NOT NULL
    REFERENCES recruitment_applications(application_id) ON DELETE RESTRICT,
  scheduled_at TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('in_person', 'phone', 'video')),
  location_or_joining_instructions TEXT
    CHECK (location_or_joining_instructions IS NULL OR length(location_or_joining_instructions) <= 2000),
  result TEXT NOT NULL DEFAULT 'pending'
    CHECK (result IN ('pending', 'passed', 'failed', 'rescheduled', 'cancelled')),
  admin_note TEXT CHECK (admin_note IS NULL OR length(admin_note) <= 2000),
  created_by_account_id TEXT NOT NULL,
  updated_by_account_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_recruitment_interviews_application
  ON recruitment_interviews(application_id, scheduled_at);

CREATE TABLE IF NOT EXISTS recruitment_documents (
  document_id TEXT PRIMARY KEY NOT NULL,
  application_id TEXT NOT NULL
    REFERENCES recruitment_applications(application_id) ON DELETE RESTRICT,
  owner_account_id TEXT NOT NULL,
  storage_key TEXT NOT NULL UNIQUE,
  document_kind TEXT NOT NULL
    CHECK (document_kind IN (
      'applicant_cv', 'applicant_photo', 'identity_proof', 'address_proof',
      'education_proof', 'experience_proof', 'other_applicant_document',
      'offer_letter', 'joining_letter', 'company_document'
    )),
  original_filename TEXT NOT NULL CHECK (length(original_filename) BETWEEN 1 AND 255),
  content_type TEXT NOT NULL
    CHECK (content_type IN ('application/pdf', 'image/jpeg', 'image/png')),
  byte_size INTEGER NOT NULL CHECK (byte_size BETWEEN 1 AND 1572864),
  sha256_hex TEXT NOT NULL CHECK (length(sha256_hex) = 64),
  uploaded_by_account_id TEXT NOT NULL,
  uploader_role TEXT NOT NULL CHECK (uploader_role IN ('admin', 'customer', 'driver', 'service_provider')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  deleted_at TEXT,
  deleted_by_account_id TEXT,
  CHECK (
    (deleted_at IS NULL AND deleted_by_account_id IS NULL) OR
    (deleted_at IS NOT NULL AND deleted_by_account_id IS NOT NULL)
  )
);
CREATE INDEX IF NOT EXISTS idx_recruitment_documents_owner
  ON recruitment_documents(owner_account_id, application_id, created_at);

CREATE TABLE IF NOT EXISTS recruitment_audit_log (
  audit_id TEXT PRIMARY KEY NOT NULL,
  application_id TEXT NOT NULL
    REFERENCES recruitment_applications(application_id) ON DELETE RESTRICT,
  actor_account_id TEXT NOT NULL,
  actor_role TEXT NOT NULL CHECK (actor_role IN ('admin', 'customer', 'driver', 'service_provider')),
  action TEXT NOT NULL CHECK (length(action) BETWEEN 1 AND 80),
  target_type TEXT NOT NULL CHECK (target_type IN ('application', 'status', 'interview', 'document')),
  target_id TEXT,
  details_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(details_json)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_recruitment_audit_application
  ON recruitment_audit_log(application_id, created_at);

-- Audit entries are append-only. Application data and document metadata remain
-- mutable only through authenticated Worker services with explicit authorization.
CREATE TRIGGER IF NOT EXISTS recruitment_audit_no_update
BEFORE UPDATE ON recruitment_audit_log
BEGIN
  SELECT RAISE(ABORT, 'RECRUITMENT_AUDIT_APPEND_ONLY');
END;

CREATE TRIGGER IF NOT EXISTS recruitment_audit_no_delete
BEFORE DELETE ON recruitment_audit_log
BEGIN
  SELECT RAISE(ABORT, 'RECRUITMENT_AUDIT_APPEND_ONLY');
END;
