import { normalizePhone, validPassword } from "./credentials.js";

const encoder = new TextEncoder();
const ITERATIONS = 210000;
const ID = /^[A-Za-z0-9._:-]{1,128}$/;

function equalSecret(left, right) {
  if (typeof left !== "string" || typeof right !== "string") return false;
  const a = encoder.encode(left);
  const b = encoder.encode(right);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

function base64url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

async function passwordRecord(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", encoder.encode(password),
    "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({
    name: "PBKDF2", salt, iterations: ITERATIONS, hash: "SHA-256"
  }, key, 256);
  return {
    passwordScheme: "pbkdf2-sha256-v1",
    passwordIterations: ITERATIONS,
    passwordSalt: base64url(salt),
    passwordHash: base64url(new Uint8Array(bits))
  };
}

/**
 * One-time first-Admin bootstrap. This is intentionally not a public
 * self-registration flow: callers must possess the out-of-band Worker secret.
 * D1 batch makes account + admin-root link one atomic unit.
 */
export function createInitialAdminBootstrap({ db, bootstrapSecret, idGenerator = () => crypto.randomUUID() }) {
  if (!db || typeof db.batch !== "function" || typeof db.prepare !== "function") {
    throw new Error("D1 transactional batch is required");
  }

  return async function bootstrap(input) {
    if (!input || typeof input !== "object" || Array.isArray(input) ||
        Object.keys(input).some(key => !["bootstrapSecret", "displayName", "phone", "password"].includes(key)) ||
        !equalSecret(input.bootstrapSecret, bootstrapSecret) ||
        typeof bootstrapSecret !== "string" || bootstrapSecret.length < 32) {
      throw new Error("BOOTSTRAP_UNAUTHORIZED");
    }

    const displayName = typeof input.displayName === "string" ? input.displayName.trim() : "";
    const phone = normalizePhone(input.phone);
    if (displayName.length < 2 || displayName.length > 120 ||
        !phone || !validPassword(input.password)) {
      throw new Error("INVALID_BOOTSTRAP_INPUT");
    }

    const accountId = idGenerator();
    const firebaseUid = idGenerator();
    const linkId = idGenerator();
    if (![accountId, firebaseUid, linkId].every(value =>
      typeof value === "string" && ID.test(value))) {
      throw new Error("BOOTSTRAP_ID_GENERATION_FAILED");
    }
    const passwordHash = JSON.stringify(await passwordRecord(input.password));
    const accountPath = `accounts/${accountId}`;

    const accountInsert = db.prepare(`
      INSERT INTO auth_accounts
        (account_id, display_name, phone_e164, roles_json, password_hash_json,
         firebase_uid, auth_version, account_path, status)
      SELECT ?1, ?2, ?3, '[\"admin\"]', ?4, ?5, 1, ?6, 'active'
       WHERE NOT EXISTS (
         SELECT 1 FROM auth_accounts a, json_each(a.roles_json) r
          WHERE a.status = 'active' AND r.value = 'admin'
       )
      RETURNING account_id
    `).bind(accountId, displayName, phone, passwordHash, firebaseUid, accountPath);

    const linkInsert = db.prepare(`
      INSERT INTO auth_role_resource_links
        (link_id, account_id, role, resource_id, provisioned_by)
      SELECT ?1, a.account_id, 'admin', 'admin-root', 'bootstrap:initial-admin'
        FROM auth_accounts a
       WHERE a.account_id = ?2 AND a.status = 'active'
         AND EXISTS (SELECT 1 FROM json_each(a.roles_json) r WHERE r.value = 'admin')
      RETURNING link_id
    `).bind(linkId, accountId);

    let results;
    try {
      results = await db.batch([accountInsert, linkInsert]);
    } catch {
      throw new Error("BOOTSTRAP_CONFLICT_OR_DATABASE_FAILURE");
    }
    const accountCreated = Number(results?.[0]?.meta?.changes || 0) === 1;
    const linkCreated = Number(results?.[1]?.meta?.changes || 0) === 1;
    if (!accountCreated || !linkCreated) {
      throw new Error("ADMIN_ALREADY_EXISTS_OR_BOOTSTRAP_FAILED");
    }
    return Object.freeze({ accountId, role: "admin", resourceId: "admin-root" });
  };
}
