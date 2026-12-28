import {
  normalizePhone, verifyPassword, validateResolvedAccount, ALLOWED_ROLES
} from "./credentials.js";
import {
  signFirebaseCustomToken, exchangeFirebaseCustomToken
} from "./firebase-custom-token.js";

const encoder = new TextEncoder();

async function digestKey(value) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Dependency-injected login service.
 *
 * repository.findLoginAccount({ phone, role }) must return only the one
 * authorized account record or null. It must not return a list of accounts.
 * rateLimiter.consume({ phoneHash, ipHash }) must atomically enforce limits.
 * No database path or account schema is hard-coded in this module.
 */
export function createLoginService({ repository, rateLimiter, env, fetchImpl = fetch }) {
  if (!repository || typeof repository.findLoginAccount !== "function" ||
      !rateLimiter || typeof rateLimiter.consume !== "function") {
    throw new Error("Login service dependencies are incomplete");
  }

  return async function login({ phone: rawPhone, password, role, ip = "" }) {
    const phone = normalizePhone(rawPhone);
    if (!phone || typeof password !== "string" || password.length < 1 ||
        password.length > 128 || !ALLOWED_ROLES.includes(role)) {
      throw new Error("Invalid phone, password or role");
    }

    const [phoneHash, ipHash] = await Promise.all([
      digestKey(phone), digestKey(String(ip).slice(0, 128))
    ]);
    const permitted = await rateLimiter.consume({ phoneHash, ipHash });
    if (!permitted) throw new Error("Too many login attempts");

    const account = await repository.findLoginAccount({ phone, role });
    // Use the same public failure for missing account, wrong password,
    // disabled account, role mismatch and invalid password record.
    const accountValid = validateResolvedAccount(account, role, phone);
    const passwordValid = accountValid && await verifyPassword(password, account);
    if (!accountValid || !passwordValid) {
      throw new Error("Invalid phone, password or role");
    }

    const authVersion = Number(account.authVersion);
    if (!Number.isSafeInteger(authVersion) || authVersion < 1 ||
        typeof account.firebaseUid !== "string" || !account.firebaseUid) {
      throw new Error("Account authentication is not configured");
    }

    const roles = Array.isArray(account.roles) ? account.roles : [account.role];
    const claims = {
      role,
      roles: roles.filter(value => ALLOWED_ROLES.includes(value)),
      pcAuthVersion: authVersion,
      accountId: account.accountId,
      accountPath: account.accountPath,
      panel: role
    };
    if (typeof claims.accountId !== "string" || !claims.accountId ||
        typeof claims.accountPath !== "string" || !claims.accountPath) {
      throw new Error("Account authorization mapping is not configured");
    }

    let serviceAccount;
    try {
      serviceAccount = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT_JSON || "null");
    } catch {
      throw new Error("Firebase authentication is not configured");
    }
    if (!serviceAccount || serviceAccount.project_id !== "public-service-11054") {
      throw new Error("Firebase authentication is not configured");
    }
    if (typeof env.FIREBASE_WEB_API_KEY !== "string" ||
        env.FIREBASE_WEB_API_KEY.length < 10) {
      throw new Error("Firebase authentication is not configured");
    }

    const customToken = await signFirebaseCustomToken({
      uid: account.firebaseUid, claims, serviceAccount
    });
    const session = await exchangeFirebaseCustomToken(
      customToken, env.FIREBASE_WEB_API_KEY, fetchImpl
    );
    if (session.uid && session.uid !== account.firebaseUid) {
      throw new Error("Firebase session identity mismatch");
    }
    return {
      idToken: session.idToken,
      refreshToken: session.refreshToken,
      expiresIn: session.expiresIn,
      role,
      accountId: account.accountId
    };
  };
}
