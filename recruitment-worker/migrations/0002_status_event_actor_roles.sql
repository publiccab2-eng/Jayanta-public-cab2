-- Correct the original status-event role constraint so applicant submission
-- events are recorded while preserving strict server-verified role values.
CREATE TABLE recruitment_status_events_v2 (
  event_id TEXT PRIMARY KEY NOT NULL,
  application_id TEXT NOT NULL REFERENCES recruitment_applications(application_id) ON DELETE RESTRICT,
  from_status TEXT,
  to_status TEXT NOT NULL CHECK (to_status IN ('pending','document_review','interview_scheduled','interview_completed','selected','rejected','onboarding','joined')),
  actor_account_id TEXT NOT NULL,
  actor_role TEXT NOT NULL CHECK (actor_role IN ('admin','customer','driver','service_provider')),
  note TEXT CHECK (note IS NULL OR length(note) <= 2000),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
INSERT INTO recruitment_status_events_v2
  (event_id,application_id,from_status,to_status,actor_account_id,actor_role,note,created_at)
SELECT event_id,application_id,from_status,to_status,actor_account_id,actor_role,note,created_at
FROM recruitment_status_events;
DROP TABLE recruitment_status_events;
ALTER TABLE recruitment_status_events_v2 RENAME TO recruitment_status_events;
CREATE INDEX idx_recruitment_status_events_application
  ON recruitment_status_events(application_id,created_at);
