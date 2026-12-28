import { ALLOWED_ROLES } from "./credentials.js";

/**
 * Default-deny authorization primitives for protected v2 business routes.
 * A route must explicitly declare its allowed roles and ownership rule.
 * Never accept role/accountId/owner identifiers from request bodies as proof
 * of authority; use only the authenticated principal returned by session-auth.
 */
export function authorizeRole(principal, allowedRoles) {
  if (!principal || typeof principal !== "object" ||
      typeof principal.accountId !== "string" || !principal.accountId ||
      typeof principal.uid !== "string" || !principal.uid ||
      !ALLOWED_ROLES.includes(principal.role) ||
      !Array.isArray(principal.roles) ||
      !principal.roles.includes(principal.role) ||
      !Array.isArray(allowedRoles) || allowedRoles.length < 1 ||
      allowedRoles.some(role => !ALLOWED_ROLES.includes(role))) {
    return false;
  }
  return allowedRoles.includes(principal.role);
}

/**
 * Compare a resource's server-resolved owner to the authenticated principal.
 * Call only after the resource is loaded through a trusted server repository.
 */
export function ownsAccountResource(principal, resource) {
  return Boolean(principal && resource &&
    typeof principal.accountId === "string" &&
    typeof resource.ownerAccountId === "string" &&
    resource.ownerAccountId === principal.accountId);
}

/** Require both an explicit role allow-list and an exact owner match. */
export function authorizeOwnedResource(principal, allowedRoles, resource) {
  return authorizeRole(principal, allowedRoles) &&
    ownsAccountResource(principal, resource);
}
