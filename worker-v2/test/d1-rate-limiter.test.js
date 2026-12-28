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
