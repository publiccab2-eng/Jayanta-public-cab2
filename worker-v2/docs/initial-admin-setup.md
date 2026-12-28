# Initial Admin setup (API v2)

## Login identity
Admin uses the same phone-number-and-password login as other roles:
- phone: the Admin's registered Indian mobile number;
- password: the password chosen during the one-time bootstrap;
- role: `admin`.

The display name is profile metadata, not a login credential. No Admin password is embedded in the frontend.

## One-time bootstrap endpoint
The isolated API v2 Worker has a dedicated endpoint:
`POST /v2/bootstrap/initial-admin`.

Before calling it, an authorized operator must configure a high-entropy
`ADMIN_BOOTSTRAP_SECRET` as a Worker secret (never a plain-text variable).
The secret must be at least 32 characters. The endpoint accepts the secret only in the dedicated
`x-publiccab-bootstrap-secret` request header. The JSON body contains only
`displayName`, `phone`, and `password`; use HTTPS only.
Do not put the secret or password in source control, HTML, JavaScript, URLs,
shell history, screenshots, or chat. Do not enable or use this endpoint on the
production Worker until the isolated build has passed review and the operator
has explicitly authorized the deployment.

The bootstrap implementation:
- validates and normalizes the Indian phone number;
- requires a 10–128 character password containing letters and digits;
- generates fresh account, Firebase UID, and role-link identifiers;
- stores a PBKDF2-SHA256 v1 password hash (210,000 iterations, random salt);
- creates the active `admin` account and its `admin-root` resource link in one
  D1 batch;
- refuses an existing active Admin and is additionally protected by a unique
  partial D1 index allowing only one active Admin resource link;
- returns only the new account ID, role, and resource ID—not the password,
  hash, or bootstrap secret.

The bootstrap actor is recorded as `bootstrap:initial-admin` on the initial
role-resource link. After a successful bootstrap, immediately remove the
`ADMIN_BOOTSTRAP_SECRET` Worker secret and verify that the endpoint returns
`BOOTSTRAP_NOT_CONFIGURED`. A successful bootstrap does not deploy the Worker
or change any production data.

## Current state
The route and bootstrap service are committed on the API v2 security branch.
The unique active-Admin index has been applied to the isolated D1 database
`public-cab-api-v2-auth`. No Admin account has been created. Production has
not been deployed or modified. Wait for CI and the security review before
setting the Worker secret or invoking the endpoint.
