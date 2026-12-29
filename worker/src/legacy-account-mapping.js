function invalid(message) {
  const error = new Error(message);
  error.name = "AccountMappingError";
  error.status = 403;
  return error;
}

function normalizePhone(value) {
  if (typeof value !== "string" && typeof value !== "number") return null;
  let phone = String(value).replace(/\D/g, "");
  if (phone.length === 12 && phone.startsWith("91")) phone = phone.slice(2);
  return /^\d{10}$/.test(phone) ? phone : null;
}

function validRole(value) {
  return typeof value === "string" && /^[a-z][a-z0-9_-]{1,31}$/.test(value);
}

/**
 * Build a fail-closed legacy account resolver.
 *
 * readCandidates must read only the supplied trusted node.
 * isRoleRecordMatch validates that the record actually belongs to the
 * requested role, including a role discriminator for shared nodes.
 * isEligible applies the role-specific approval/status policy.
 *
 * This resolver does not infer credential formats or Firebase UIDs and never
 * returns credential fields.
 */
export function createLegacyAccountResolver({
  roleSources, readCandidates, isRoleRecordMatch, isEligible
}) {
  if (!roleSources || typeof roleSources !== "object" || Array.isArray(roleSources)) {
    throw new TypeError("An explicit server-owned role source map is required.");
  }
  if (typeof readCandidates !== "function" ||
      typeof isRoleRecordMatch !== "function" ||
      typeof isEligible !== "function") {
    throw new TypeError("Trusted lookup, role identity and eligibility policies are required.");
  }

  const sources = new Map();
  for (const [role, node] of Object.entries(roleSources)) {
    if (!validRole(role) || typeof node !== "string" || !/^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(node)) {
      throw new TypeError("The role source map contains an invalid role or node.");
    }
    sources.set(role, node);
  }
  if (!sources.size) throw new TypeError("The role source map must not be empty.");

  return async function resolveLegacyAccount({ role, phone }) {
    if (!validRole(role) || !sources.has(role)) throw invalid("The requested account role is not supported.");
    const node = sources.get(role);
    const normalizedPhone = normalizePhone(phone);
    if (!normalizedPhone) throw invalid("A valid 10-digit phone number is required.");

    let candidates;
    try {
      candidates = await readCandidates({ role, node, phone: normalizedPhone });
    } catch {
      throw invalid("The account source could not be checked.");
    }
    if (!Array.isArray(candidates)) throw invalid("The account source returned an invalid result.");
    if (candidates.length !== 1) {
      throw invalid(candidates.length === 0
        ? "No matching account was found."
        : "The account mapping is ambiguous.");
    }

    const candidate = candidates[0];
    if (!candidate || typeof candidate !== "object" || Array.isArray(candidate) ||
        typeof candidate.key !== "string" || !candidate.key ||
        !candidate.record || typeof candidate.record !== "object" || Array.isArray(candidate.record) ||
        normalizePhone(candidate.record.phone) !== normalizedPhone) {
      throw invalid("The account record does not match the requested identity.");
    }

    let roleMatches = false;
    try {
      roleMatches = await isRoleRecordMatch({
        role, node, key: candidate.key, record: candidate.record
      });
    } catch {
      throw invalid("The account role policy could not be evaluated.");
    }
    if (roleMatches !== true) throw invalid("The account record does not belong to the requested role.");

    let eligible = false;
    try {
      eligible = await isEligible({ role, node, key: candidate.key, record: candidate.record });
    } catch {
      throw invalid("The account eligibility policy could not be evaluated.");
    }
    if (eligible !== true) throw invalid("The account is not eligible to sign in.");

    return Object.freeze({ role, legacyNode: node, legacyKey: candidate.key, phone: normalizedPhone });
  };
}
