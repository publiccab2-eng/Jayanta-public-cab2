/**
 * Public Cab API v2 — isolated authentication primitives.
 * No database schema, account lookup, token issuance, or production data access is
 * assumed here. Callers must supply an account record obtained through an
 * explicitly authorized backend repository adapter.
 */
const encoder = new TextEncoder();

export const ALLOWED_ROLES = Object.freeze([
  "customer", "driver", "service_provider", "employee", "manager", "admin",
  "applicant", "society_owner", "security_guard", "flat_member"
]);

export function normalizePhone(value, countryCode = "91") {
  if (typeof value !== "string") return null;
  const digits = value.replace(/\D/g, "");
  const local = digits.startsWith(countryCode) && digits.length === 12
    ? digits.slice(countryCode.length)
    : digits;
  if (!/^[6-9]\d{9}$/.test(local)) return null;
  return `+${countryCode}${local}`;
}

export function validPassword(value) {
  return typeof value === "string" &&
    value.length >= 10 && value.length <= 128 &&
    /[A-Za-z]/.test(value) && /\d/.test(value);
}

function decodeBase64Url(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value)) {
    throw new Error("Malformed credential encoding");
  }
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - base64.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, c => c.charCodeAt(0));
}

function constantTimeEqual(a, b) {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let i = 0; i < a.length; i++) difference |= a[i] ^ b[i];
  return difference === 0;
}

/**
 * Supports only the documented PBKDF2-SHA256 v1 record shape.
 * Unknown schemes and out-of-range iteration counts fail closed.
 */
export async function verifyPassword(password, record) {
  if (typeof password !== "string" || !record ||
      record.passwordScheme !== "pbkdf2-sha256-v1" ||
      !Number.isInteger(record.passwordIterations) ||
      record.passwordIterations < 210000 ||
      record.passwordIterations > 1000000) return false;

  try {
    const salt = decodeBase64Url(record.passwordSalt);
    const expected = decodeBase64Url(record.passwordHash);
    if (salt.length < 16 || expected.length !== 32) return false;
    const material = await crypto.subtle.importKey(
      "raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]
    );
    const bits = await crypto.subtle.deriveBits({
      name: "PBKDF2", salt, iterations: record.passwordIterations, hash: "SHA-256"
    }, material, 256);
    return constantTimeEqual(new Uint8Array(bits), expected);
  } catch {
    return false;
  }
}

/**
 * Validates server-resolved identity data before token issuance.
 * The account resolver must enforce unique phone/role mapping and active status.
 */
export function validateResolvedAccount(account, requestedRole, normalizedPhone) {
  if (!account || account.active !== true || account.phone !== normalizedPhone) return false;
  if (!ALLOWED_ROLES.includes(requestedRole)) return false;
  const roles = Array.isArray(account.roles) ? account.roles : [account.role];
  return roles.length > 0 &&
    roles.every(role => typeof role === "string" && ALLOWED_ROLES.includes(role)) &&
    new Set(roles).size === roles.length &&
    roles.includes(requestedRole);
}
