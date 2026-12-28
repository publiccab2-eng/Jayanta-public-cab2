/** Resolve the current authenticated user's active role-resource link. */
export function createMeService({ authenticate, roleResourceLinks }) {
  if (typeof authenticate !== "function" ||
      !roleResourceLinks ||
      typeof roleResourceLinks.findActiveLinkForPrincipal !== "function") {
    throw new Error("Current-user dependencies are required");
  }

  return async function getCurrentUser(token) {
    if (typeof token !== "string" || token.length < 20) {
      throw new Error("UNAUTHORIZED");
    }
    const principal = await authenticate(token);
    const link = await roleResourceLinks.findActiveLinkForPrincipal(principal);
    if (!link || link.status !== "active" ||
        link.accountId !== principal.accountId ||
        link.role !== principal.role ||
        typeof link.resourceId !== "string" || !link.resourceId) {
      return null;
    }
    return Object.freeze({ principal, resourceId: link.resourceId });
  };
}
