-- Additive indexes only. Existing Recruitment tables and rows are preserved.
CREATE INDEX IF NOT EXISTS idx_recruitment_applications_owner_submitted ON recruitment_applications(applicant_account_id, submitted_at DESC);
CREATE INDEX IF NOT EXISTS idx_recruitment_applications_status_submitted ON recruitment_applications(status, submitted_at DESC);
CREATE INDEX IF NOT EXISTS idx_recruitment_documents_owner_created ON recruitment_documents(owner_account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_recruitment_documents_application ON recruitment_documents(application_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_recruitment_interviews_application ON recruitment_interviews(application_id, scheduled_at DESC);
CREATE INDEX IF NOT EXISTS idx_recruitment_status_events_application ON recruitment_status_events(application_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_recruitment_audit_application ON recruitment_audit_log(application_id, created_at DESC);
