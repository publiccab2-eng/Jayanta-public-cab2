import { normalizePhone, validPassword } from "./credentials.js";

const encoder = new TextEncoder();
const ITERATIONS = 210000;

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
  return btoa(binary).replace(/\\+/g, "-").replace(/\\//g, "_").replace(/=+$/g, "");
}

async function passwordRecord(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", encoder.encode(password),
    "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({
    name: "PBKDF2", salt, iterations: ITERATIONS, hash: "SHA-256"
  }, key, 256);
  return JSON.stringify({
    passwordScheme: "pbkdf2-sha256-v1",
    passwordIterations: ITERATIONS,
    passwordSalt: base64url(salt),
    passwordHash: base64url(new Uint8Array(bits))
  });
}

export function createAdminRecoveryService({ db, recoveryCode }) {
  if (!db || typeof db.prepare !== "function" ||
      typeof db.batch !== "function") throw new Error("D1 transactional batch is required");

  function verify(suppliedCode) {
    if (typeof recoveryCode !== "string" || !/^\\d{8,32}$/.test(recoveryCode)) {
      throw new Error("RECOVERY_NOT_CONFIGURED");
    }
    if (!equalSecret(suppliedCode, recoveryCode)) throw new Error("RECOVERY_UNAUTHORIZED");
    return Object.freeze({ verified: true });
  }

  async function reset({ code, phone: rawPhone, password }) {
    verify(code);
    const phone = normalizePhone(rawPhone);
    if (!phone || !validPassword(password)) throw new Error("INVALID_RECOVERY_INPUT");

    const admin = await db.prepare(`
      SELECT a.account_id
        FROM auth_accounts a
       WHERE a.status = 'active'
         AND EXISTS (SELECT 1 FROM json_each(a.roles_json) r WHERE r.value = 'admin')
         AND EXISTS (
           SELECT 1 FROM auth_role_resource_links l
            WHERE l.account_id = a.account_id AND l.role = 'admin'
              AND l.resource_id = 'admin-root' AND l.status = 'active'
         )
       LIMIT 1
    `).first();
    if (!admin || typeof admin.account_id !== "string") {
      throw new Error("ADMIN_ACCOUNT_NOT_FOUND");
    }

    const hash = await passwordRecord(password);
    try {
      const result = await db.prepare(`
        UPDATE auth_accounts
           SET phone_e164 = ?1,
               password_hash_json = ?2,
               auth_version = auth_version + 1,
               updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE account_id = ?3 AND status = 'active'
           AND EXISTS (SELECT 1 FROM json_each(roles_json) r WHERE r.value = 'admin')
        RETURNING account_id
      `).bind(phone, hash, admin.account_id).run();
      if (Number(result?.meta?.changes || 0) !== 1) {
        throw new Error("ADMIN_ACCOUNT_NOT_FOUND");
      }
    } catch (error) {
      if (error.message === "ADMIN_ACCOUNT_NOT_FOUND") throw error;
      if (/unique|constraint/i.test(String(error.message))) {
        throw new Error("PHONE_ALREADY_IN_USE");
      }
      throw new Error("RECOVERY_DATABASE_FAILURE");
    }
    return Object.freeze({ role: "admin", updated: true });
  }

  return Object.freeze({ verify, reset });
}
