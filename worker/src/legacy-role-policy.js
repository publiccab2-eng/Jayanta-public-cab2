/**
 * Reviewed legacy role-to-node contract for the fresh authentication layer.
 *
 * This is deliberately a source map, not a credential migration or a login
 * endpoint. Customer and company-owner authentication remain excluded until
 * their authoritative credential and UID contracts are verified.
 */
export const LEGACY_ROLE_SOURCES = Object.freeze({
  driver: "drivers",
  serviceprovider: "serviceProviders",
  manager: "partners",
  worker: "partners"
});

/**
 * Validate role identity inside shared legacy nodes. A node match alone is
 * insufficient for roles that share the partners collection.
 */
export function isLegacyRoleRecordMatch({ role, node, record }) {
  if (!record || typeof record !== "object" || Array.isArray(record)) return false;
  if (LEGACY_ROLE_SOURCES[role] !== node) return false;

  if (role === "manager" || role === "worker") {
    return record.role === role;
  }

  // Driver and Service Provider records do not consistently carry a
  // server-verified role discriminator in the inspected registration flows.
  // Their source node is therefore the only role discriminator at this stage.
  return role === "driver" || role === "serviceprovider";
}
