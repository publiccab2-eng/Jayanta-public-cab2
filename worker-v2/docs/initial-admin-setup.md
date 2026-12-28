# Initial Admin setup (API v2)

## Current state
The API v2 login endpoint already accepts `phone`, `password`, and `role`.
Admin login uses the same phone/password flow as other roles, with
`role: "admin"`. A separate Admin password is not embedded in the frontend.

The isolated `auth_accounts` table stores the normalized phone number, roles,
password hash record, Firebase UID, auth version, account path and status.
Migration 0006 adds an optional display name. The API v2 Admin role-resource
routes are protected by a verified Firebase ID token and require the active
principal role to be exactly `admin`.

## Initial account is not yet provisioned
There is intentionally no public self-registration route for the Admin role.
Do not add an Admin through the normal customer/driver registration flow and
do not put an Admin password, bootstrap secret, or Firebase service-account
credential in HTML, JavaScript, Git, or chat.

Before first Admin login can work, an authorized operator must provision one
Admin record in the isolated API v2 auth database using a reviewed, one-time
server-side bootstrap procedure. That procedure must:
- accept the Admin display name and normalized Indian phone number;
- validate a strong password (10–128 chars, letters and digits);
- create a fresh Firebase UID and a PBKDF2-SHA256 v1 password record;
- insert exactly one active account with roles_json set to ["admin"] and
  account_path set to the dedicated Admin account path;
- refuse to run if any active Admin account already exists;
- use a one-time secret stored only as a Worker secret or an authenticated
  operator environment variable, never as a request field;
- avoid returning the password hash, bootstrap secret, or service credentials;
- record an audit event and require explicit operator confirmation.

No bootstrap credential or Admin account has been created by this change.
Production remains untouched.
