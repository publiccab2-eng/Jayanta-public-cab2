/**
 * D1-backed atomic login rate limiter for API v2.
 * Requires a dedicated D1 binding named AUTH_DB. Never use in-memory counters.
 * The migration is in migrations/0001_auth_rate_limits.sql.
 */
const MAX_ATTEMPTS = 8;
const WINDOW_MS = 15 * 60 * 1000;
const LOCK_MS = 15 * 60 * 1000;

export function createD1LoginRateLimiter(db, now = () => Date.now()) {
  if (!db || typeof db.prepare !== "function") {
    throw new Error("AUTH_DB binding is required");
  }

  return {
    async consume({ phoneHash, ipHash }) {
      if (!/^[a-f0-9]{64}$/.test(phoneHash) || !/^[a-f0-9]{64}$/.test(ipHash)) {
        throw new Error("Invalid rate-limit key");
      }
      const timestamp = now();
      const keys = [`phone:${phoneHash}`, `ip:${ipHash}`];

      // A single D1 batch is transactional. Each row update is atomic:
      // expired windows reset; active locks remain locked; threshold locks.
      const statements = keys.map(key => db.prepare(`
        INSERT INTO auth_login_limits (key_hash, window_started_at, attempts, locked_until, updated_at)
        VALUES (?, ?, 1, 0, ?)
        ON CONFLICT(key_hash) DO UPDATE SET
          attempts = CASE
            WHEN auth_login_limits.locked_until > ? THEN auth_login_limits.attempts
            WHEN ? - auth_login_limits.window_started_at >= ? THEN 1
            ELSE auth_login_limits.attempts + 1
          END,
          window_started_at = CASE
            WHEN auth_login_limits.locked_until > ? THEN auth_login_limits.window_started_at
            WHEN ? - auth_login_limits.window_started_at >= ? THEN ?
            ELSE auth_login_limits.window_started_at
          END,
          locked_until = CASE
            WHEN auth_login_limits.locked_until > ? THEN auth_login_limits.locked_until
            WHEN ? - auth_login_limits.window_started_at >= ? THEN 0
            WHEN auth_login_limits.attempts + 1 >= ? THEN ? + ?
            ELSE 0
          END,
          updated_at = ?
      `).bind(
        key, timestamp, timestamp,
        timestamp, timestamp, WINDOW_MS,
        timestamp, timestamp, WINDOW_MS, timestamp,
        timestamp, timestamp, WINDOW_MS, MAX_ATTEMPTS, timestamp, LOCK_MS,
        timestamp
      ));
      await db.batch(statements);

      const rows = await db.prepare(
        "SELECT attempts, locked_until FROM auth_login_limits WHERE key_hash IN (?, ?)"
      ).bind(...keys).all();
      const records = rows.results || [];
      return records.length === 2 && records.every(row =>
        Number(row.locked_until || 0) <= timestamp &&
        Number(row.attempts || 0) <= MAX_ATTEMPTS
      );
    }
  };
}
