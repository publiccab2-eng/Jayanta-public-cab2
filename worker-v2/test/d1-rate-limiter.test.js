import { test } from "node:test";
import assert from "node:assert/strict";
import { createD1LoginRateLimiter } from "../src/auth/d1-rate-limiter.js";

const hash = "a".repeat(64);

test("requires D1 binding and hashed identifiers", async () => {
  assert.throws(() => createD1LoginRateLimiter(null), /AUTH_DB/);
  const limiter = createD1LoginRateLimiter({
    prepare() { return { bind() { return this; } }; },
    async batch() { return []; }
  });
  await assert.rejects(() => limiter.consume({ phoneHash: "123", ipHash: hash }), /Invalid rate-limit key/);
});

test("performs a single atomic batch for phone and IP counters", async () => {
  const calls = { batch: 0, select: 0, bound: [] };
  const db = {
    prepare(sql) {
      return {
        bind(...values) {
          calls.bound.push(values);
          return {
            sql,
            async all() {
              calls.select++;
              return { results: [
                { attempts: 1, locked_until: 0 },
                { attempts: 1, locked_until: 0 }
              ] };
            }
          };
        }
      };
    },
    async batch(statements) {
      calls.batch++;
      assert.equal(statements.length, 2);
      return [];
    }
  };
  const limiter = createD1LoginRateLimiter(db, () => 1900000000000);
  assert.equal(await limiter.consume({ phoneHash: hash, ipHash: "b".repeat(64) }), true);
  assert.equal(calls.batch, 1);
  assert.equal(calls.select, 1);
});

test("fails closed if D1 does not return both limiter rows", async () => {
  const db = {
    prepare() {
      return { bind() { return { async all() { return { results: [] }; } }; } };
    },
    async batch() { return []; }
  };
  const limiter = createD1LoginRateLimiter(db);
  assert.equal(await limiter.consume({ phoneHash: hash, ipHash: "b".repeat(64) }), false);
});


test("keeps phone and IP counters separate and binds only hashed keys", async () => {
  const bound = [];
  const db = {
    prepare(sql) {
      return {
        bind(...values) {
          bound.push({ sql, values });
          return {
            async all() {
              return { results: [
                { attempts: 3, locked_until: 0 },
                { attempts: 4, locked_until: 0 }
              ] };
            }
          };
        }
      };
    },
    async batch(statements) {
      assert.equal(statements.length, 2);
    }
  };
  const phoneHash = "c".repeat(64);
  const ipHash = "d".repeat(64);
  const limiter = createD1LoginRateLimiter(db, () => 1900000000000);
  assert.equal(await limiter.consume({ phoneHash, ipHash }), true);
  assert.equal(bound.length, 3);
  assert.deepEqual(bound[0].values.slice(0, 1), ["phone:" + phoneHash]);
  assert.deepEqual(bound[1].values.slice(0, 1), ["ip:" + ipHash]);
  assert.deepEqual(bound[2].values, ["phone:" + phoneHash, "ip:" + ipHash]);
  assert.equal(bound.some(item => item.values.some(value =>
    value === phoneHash || value === ipHash
  )), false);
});

test("fails closed when either phone or IP counter is locked or over threshold", async () => {
  for (const results of [
    [{ attempts: 9, locked_until: 0 }, { attempts: 1, locked_until: 0 }],
    [{ attempts: 1, locked_until: 1900000000001 }, { attempts: 1, locked_until: 0 }],
    [{ attempts: 1, locked_until: 0 }]
  ]) {
    const db = {
      prepare() { return { bind() { return { async all() { return { results }; } }; } }; },
      async batch() { return []; }
    };
    const limiter = createD1LoginRateLimiter(db, () => 1900000000000);
    assert.equal(await limiter.consume({ phoneHash: hash, ipHash: "b".repeat(64) }), false);
  }
});
