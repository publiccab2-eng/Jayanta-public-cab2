const TARGET_ROLES = Object.freeze(["customer", "driver", "service_provider"]);
const ID = /^[A-Za-z0-9._:-]{1,256}$/;

/**
 * Admin-only role/resource provisioning. The actor is always derived from a
 * verified Firebase session; request bodies cannot supply audit identities.
 */
export function createRoleResourceAdminService({
  authenticate, roleResourceLinks, idGenerator = () => crypto.randomUUID()
}) {
  if (typeof authenticate !== "function" || !roleResourceLinks ||
      typeof roleResourceLinks.provisionLink !== "function" ||
      typeof roleResourceLinks.revokeActiveLinkForPrincipal !== "function" ||
      typeof idGenerator !== "function") {
    throw new Error("Admin role-resource dependencies are required");
  }

  async function adminPrincipal(token) {
    if (typeof token !== "string" || token.length < 20) throw new Error("UNAUTHORIZED");
    let principal;
    try {
      principal = await authenticate(token);
    } catch {
      throw new Error("UNAUTHORIZED");
    }
    if (!principal || principal.role !== "admin" ||
        typeof principal.uid !== "string" || !ID.test(principal.uid) ||
        !Array.isArray(principal.roles) || !principal.roles.includes("admin")) {
      throw new Error("FORBIDDEN");
    }
    return principal;
  }

  return Object.freeze({
    async provision(token, input) {
      const actor = await adminPrincipal(token);
      if (!input || typeof input !== "object" || Array.isArray(input) ||
          Object.keys(input).some(key => !["accountId", "role", "resourceId"].includes(key)) ||
          typeof input.accountId !== "string" || !ID.test(input.accountId) ||
          !TARGET_ROLES.includes(input.role) ||
          typeof input.resourceId !== "string" || !ID.test(input.resourceId)) {
        throw new Error("INVALID_REQUEST");
      }
      const linkId = idGenerator();
      if (typeof linkId !== "string" || !ID.test(linkId)) {
        throw new Error("LINK_ID_GENERATION_FAILED");
      }
      return roleResourceLinks.provisionLink({
        linkId, accountId: input.accountId, role: input.role,
        resourceId: input.resourceId, provisionedBy: actor.uid
      });
    },

    async revoke(token, input) {
      const actor = await adminPrincipal(token);
      if (!input || typeof input !== "object" || Array.isArray(input) ||
          Object.keys(input).some(key => !["accountId", "role"].includes(key)) ||
          typeof input.accountId !== "string" || !ID.test(input.accountId) ||
          !TARGET_ROLES.includes(input.role)) {
        throw new Error("INVALID_REQUEST");
      }
      return roleResourceLinks.revokeActiveLinkForPrincipal({
        accountId: input.accountId, role: input.role,
        roles: [input.role]
      }, actor.uid);
    }
  });
}
