-- Add a display name for fresh API v2 accounts. No legacy data is copied.
ALTER TABLE auth_accounts ADD COLUMN display_name TEXT
  CHECK (display_name IS NULL OR length(display_name) BETWEEN 1 AND 120);
