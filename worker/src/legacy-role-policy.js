import { createLegacyAccountResolver } from "./legacy-account-mapping.js";

export const LEGACY_ROLE_SOURCES = Object.freeze({
  driver: "drivers",
  serviceprovider: "serviceProviders",
  manager: "partners",
  worker: "partners"
});

/**
 * Bind the reviewed role-source map and record discriminator to the generic
 * resolver. Candidate reads and eligibility remain injected trusted policies;
 * no HTTP endpoint, credentials, or Firebase UID mapping is created here.
 */
export function createReviewedLegacyAccountResolver({ readCandidates, isEligible }) {
  return createLegacyAccountResolver({
    roleSources: LEGACY_ROLE_SOURCES,
    readCandidates,
    isRoleRecordMatch: async ({ role, node, record }) => isLegacyRoleRecordMatch({ role, node, record }),
    isEligible
  });
}

export function isLegacyRoleRecordMatch({ role, node, record }) {
  if (!record || typeof record !== "object" || Array.isArray(record)) return false;
  if (LEGACY_ROLE_SOURCES[role] !== node) return false;
  if (role === "manager" || role === "worker") return record.role === role;
  return role === "driver" || role === "serviceprovider";
}
