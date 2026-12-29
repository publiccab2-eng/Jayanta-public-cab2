const ROLE_CONTRACTS = Object.freeze({
  staff: Object.freeze({ node: "partners", keyPrefix: "STFF_" }),
  worker: Object.freeze({ node: "partners", keyPrefix: "FW_" })
});

function normalizePhone(value) {
  if (typeof value !== "string" && typeof value !== "number") return null;
  let digits = String(value).replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) digits = digits.slice(2);
  return /^\d{10}$/.test(digits) ? digits : null;
}

/**
 * Validate the source-owned role identity for the legacy Manager/Field Worker
 * records. "staff" is the exact stored role used by the existing Manager panel;
 * "worker" is the exact stored Field Worker role. Never infer one from a key.
 *
 * This helper does not authenticate credentials, assign a Firebase UID, decide
 * account eligibility, or authorize access to application data.
 */
export function validatePartnerRoleRecord({ role, key, record }) {
  const contract = ROLE_CONTRACTS[role];
  if (!contract || typeof key !== "string" || !key ||
      !record || typeof record !== "object" || Array.isArray(record)) {
    return null;
  }

  const phone = normalizePhone(record.phone);
  if (!phone || record.role !== role || record.id !== key ||
      key !== contract.keyPrefix + phone) {
    return null;
  }

  return Object.freeze({
    role,
    node: contract.node,
    key,
    phone
  });
}
