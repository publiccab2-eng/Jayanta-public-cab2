-- Enforce the single active initial Admin identity at the database boundary.
-- Historical revoked links remain untouched.
CREATE UNIQUE INDEX IF NOT EXISTS uq_auth_one_active_admin_resource
  ON auth_role_resource_links(role)
  WHERE role = 'admin' AND status = 'active';
