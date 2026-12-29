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
 * roleSources is an explicit server-owned map: role -> legacy RTDB node.
 * readCandidates must perform a trusted server-side read and return an array
 * of { key, record } candidates from only that node.
 * isEligible must apply the reviewed, role-specific status/approval policy.
 *
 * No default role/node map, password interpretation, or UID mapping is
 * invented here. This resolver never returns credential fields.
 */
export function createLegacyAccountResolver({ roleSources, readCandidates, isEligible }) {
  if (!roleSources || typeof roleSources !== "object" || Array.isArray(roleSources)) {
    throw new TypeError("An explicit server-owned role source map is required.");
  }
  if (typeof readCandidates !== "function" || typeof isEligible !== "function") {
    throw new TypeError("Trusted candidate lookup and account eligibility policy are required.");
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
    const normalizedPhone = normalizePhone(phone);
    if (!normalizedPhone) throw invalid("A valid 10-digit phone number is required.");

    let candidates;
    try {
      candidates = await readCandidates({ role, node: sources.get(role), phone: normalizedPhone });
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

    let eligible = false;
    try {
      eligible = await isEligible({ role, node: sources.get(role), key: candidate.key, record: candidate.record });
    } catch {
      throw invalid("The account eligibility policy could not be evaluated.");
    }
    if (eligible !== true) throw invalid("The account is not eligible to sign in.");

    return Object.freeze({
      role,
      legacyNode: sources.get(role),
      legacyKey: candidate.key,
      phone: normalizedPhone
    });
  };
}
