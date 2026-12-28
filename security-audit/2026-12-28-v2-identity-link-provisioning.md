# API v2 fresh identity-link provisioning gate

Date: 2026-12-28

## Scope

Migration `0003_auth_role_resource_links.sql` adds explicit links between an
already-provisioned fresh `auth_accounts` identity and one fresh business
resource for Customer, Driver, or Service Provider. It does not import or
reference legacy Firebase RTDB data.

## Invariants

- Only `customer`, `driver`, and `service_provider` can be linked by this
  first-stage table. Other roles remain blocked until their own resource and
  relationship models are specified.
- A fresh auth account can have at most one active-or-revoked link per role;
  a business resource can be linked to at most one account per role.
- The resource identifier is an opaque backend identifier, not a client-
  supplied database path. The table intentionally stores no public URL,
  password, profile fields, or document data.
- Foreign-key restriction prevents deleting an auth account while link records
  remain. Account deletion must use a separately audited, transactional
  workflow that revokes/removes dependent records in the correct order.
- A link is not proof of identity by itself. Provisioning must verify the
  newly created resource using trusted server-side data and an authorized
  operator/workflow; never accept accountId, role, resourceId, or owner claims
  from an untrusted request as authorization evidence.
- Registration must remain pending until the relevant approval workflow is
  satisfied. Linking and activation are separate decisions.
- No automatic backfill, legacy lookup, production cutover, or data deletion.

## Provisioning transaction

1. Authenticate the provisioning actor and enforce an explicit action-level
   permission.
2. Load the fresh auth account and fresh resource server-side; verify active
   account state, role membership, resource type, and exact ownership/identity
   relationship.
3. Insert the link with a generated opaque link ID and the actor identifier.
4. Treat uniqueness conflicts as a hard failure; do not overwrite or silently
   reassign an existing link.
5. Record an audit event in the same transaction before reporting success.
6. Keep the business resource's approval/status independent of authentication.

## Read projection gate

Do not expose `/v2/me` until a server-side repository can load the linked
resource, validate its role and status, and return a strict role-specific DTO.
Never return password fields, document/storage URLs, private payment data,
hidden fare components, driver earnings to customers, or other roles' records.
