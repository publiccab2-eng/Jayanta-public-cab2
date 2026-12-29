import test from "node:test";
import assert from "node:assert/strict";
import { createFirebaseUidMappingResolver } from "../src/firebase-uid-mapping.js";

const identity = Object.freeze({
  role: "driver",
  legacyNode: "drivers",
  legacyKey: "DRV_9876543210",
  phone: "9876543210"
});

function mapping(overrides = {}) {
  return { ...identity, uid: "firebase-uid-001", ...overrides };
}

test("resolves only an exact, server-owned legacy identity mapping", async () => {
  const resolve = createFirebaseUidMappingResolver({
    readUidMappings: async (query) => {
      assert.deepEqual(query, identity);
      return [mapping()];
    }
  });
  assert.deepEqual(await resolve(identity), { uid: "firebase-uid-001", role: "driver" });
});

test("denies missing and duplicate UID mappings", async () => {
  for (const rows of [[], [mapping(), mapping({ uid: "firebase-uid-002" })]]) {
    const resolve = createFirebaseUidMappingResolver({ readUidMappings: async () => rows });
    await assert.rejects(resolve(identity), { status: 403 });
  }
});

test("denies malformed UID values", async () => {
  for (const uid of ["", "  ", "uid with spaces", "x".repeat(129), null, 123]) {
    const resolve = createFirebaseUidMappingResolver({
      readUidMappings: async () => [mapping({ uid })]
    });
    await assert.rejects(resolve(identity), { status: 403 });
  }
});

test("denies mismatched role, node, legacy key or phone", async () => {
  const variants = [
    { role: "customer" },
    { legacyNode: "partners" },
    { legacyKey: "DRV_other" },
    { phone: "9999999999" }
  ];
  for (const override of variants) {
    const resolve = createFirebaseUidMappingResolver({
      readUidMappings: async () => [mapping(override)]
    });
    await assert.rejects(resolve(identity), { status: 403 });
  }
});

test("fails closed when the trusted mapping store throws or returns malformed data", async () => {
  const readers = [
    async () => { throw new Error("synthetic read failure"); },
    async () => ({ uid: "firebase-uid-001" })
  ];
  for (const readUidMappings of readers) {
    const resolve = createFirebaseUidMappingResolver({ readUidMappings });
    await assert.rejects(resolve(identity), { status: 403 });
  }
});

test("rejects invalid input before querying the mapping store", async () => {
  let reads = 0;
  const resolve = createFirebaseUidMappingResolver({
    readUidMappings: async () => { reads += 1; return [mapping()]; }
  });
  await assert.rejects(resolve({ ...identity, legacyKey: "" }), { status: 403 });
  assert.equal(reads, 0);
});

test("requires an injected trusted mapping reader", () => {
  assert.throws(() => createFirebaseUidMappingResolver({}), TypeError);
});
