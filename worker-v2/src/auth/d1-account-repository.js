import { ALLOWED_ROLES } from "./credentials.js";

function parseRoles(value) {
  let roles;
  try { roles = JSON.parse(value); } catch { return null; }
  if (!Array.isArray(roles) || roles.length < 1 ||
      roles.some(role => !ALLOWED_ROLES.includes(role)) ||
      new Set(roles).size !== roles.length) return null;
  return roles;
}

function parsePasswordHash(value) {
  try {
    const record = JSON.parse(value);
    if (!record || typeof record !== "object" || Array.isArray(record)) return null;
    return record;
  } catch { return null; }
}

/**
 * D1 adapter for the fresh, isolated auth_accounts store.
 * It deliberately performs an exact phone + requested-role lookup and
 * returns at most one row. It never reads the legacy Firebase database.
 */
export function createD1AccountRepository(db) {
  if (!db || typeof db.prepare !== "function") {
    throw new Error("A D1 AUTH_DB binding is required");
  }

  return {
    async findSessionAccountByUid(firebaseUid) {
      if (typeof firebaseUid !== "string" || !firebaseUid ||
          firebaseUid.length > 128) return null;
      const row = await db.prepare(`
        SELECT account_id, display_name, phone_e164, roles_json, firebase_uid,
               auth_version, account_path, status
          FROM auth_accounts
         WHERE firebase_uid = ?1
         LIMIT 1
      `).bind(firebaseUid).first();
      if (!row || row.status !== "active" ||
          typeof row.account_id !== "string" || !row.account_id ||
          row.account_id.length > 128 ||
          typeof row.phone_e164 !== "string" ||
          !/^\+91[6-9]\d{9}$/.test(row.phone_e164) ||
          typeof row.firebase_uid !== "string" || !row.firebase_uid ||
          row.firebase_uid.length > 128 ||
          typeof row.account_path !== "string" || !row.account_path ||
          row.account_path.length > 512 ||
          !Number.isSafeInteger(Number(row.auth_version)) ||
          Number(row.auth_version) < 1) return null;
      const roles = parseRoles(row.roles_json);
      if (!roles) return null;
      return {
        accountId: row.account_id,
        displayName: typeof row.display_name === "string" ? row.display_name : null,
        phone: row.phone_e164,
        roles,
        firebaseUid: row.firebase_uid,
        authVersion: Number(row.auth_version),
        accountPath: row.account_path,
        active: true
      };
    },

    async findLoginAccount({ phone, role }) {
      if (typeof phone !== "string" || !/^\+[1-9]\d{7,14}$/.test(phone) ||
          !ALLOWED_ROLES.includes(role)) return null;

      const row = await db.prepare(`
        SELECT account_id, display_name, phone_e164, roles_json, password_hash_json,
               firebase_uid, auth_version, account_path, status
          FROM auth_accounts
         WHERE phone_e164 = ?1
         LIMIT 1
      `).bind(phone).first();

      if (!row || row.status !== "active" ||
          typeof row.account_id !== "string" || !row.account_id ||
          row.account_id.length > 128 ||
          row.phone_e164 !== phone ||
          typeof row.firebase_uid !== "string" || !row.firebase_uid ||
          row.firebase_uid.length > 128 ||
          typeof row.account_path !== "string" || !row.account_path ||
          row.account_path.length > 512 ||
          !Number.isSafeInteger(Number(row.auth_version)) ||
          Number(row.auth_version) < 1) return null;
      const roles = parseRoles(row.roles_json);
      if (!roles || !roles.includes(role)) return null;

      const passwordHash = parsePasswordHash(row.password_hash_json);
      if (!passwordHash) return null;

      return {
        accountId: row.account_id,
        displayName: typeof row.display_name === "string" ? row.display_name : null,
        phone: row.phone_e164,
        role,
        roles,
        passwordScheme: passwordHash.passwordScheme,
        passwordIterations: passwordHash.passwordIterations,
        passwordSalt: passwordHash.passwordSalt,
        passwordHash: passwordHash.passwordHash,
        firebaseUid: row.firebase_uid,
        authVersion: row.auth_version,
        accountPath: row.account_path,
        active: true
      };
    }
  };
}
