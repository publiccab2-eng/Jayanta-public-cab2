# API v2 authorization boundary — 2026-12-28

## Implemented default-deny primitives
`worker-v2/src/auth/authorization.js` adds three dependency-free helpers:
- `authorizeRole(principal, allowedRoles)`: requires a valid authenticated principal, a valid active role claim in its role list, and an explicit route allow-list.
- `ownsAccountResource(principal, resource)`: exact comparison between authenticated account ID and a server-resolved resource owner.
- `authorizeOwnedResource(principal, allowedRoles, resource)`: requires both checks.

The helpers deliberately do not accept request-body account IDs or roles as evidence. Route implementations must obtain the principal from `createSessionAuthenticator` and load resource ownership from a trusted server-side repository before invoking the ownership check.

## Tests added
- missing/malformed principal denied
- invalid/empty allow-list denied
- wrong role denied
- exact owner accepted
- different owner denied
- both role and ownership required

## Important scope
These are authorization primitives, not completed business APIs. No customer, driver, service-provider, employee, admin, or Society Gate data endpoint is exposed by this change. The exact endpoint and field allow-lists must be mapped against the existing UI workflows and backend data model before adding routes. No frontend, production database, Firebase rules, Worker deployment, or production route was changed.
