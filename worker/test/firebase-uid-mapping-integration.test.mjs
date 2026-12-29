import test from "node:test";
import assert from "node:assert/strict";
import { createFirebaseUidMappingResolver } from "../src/firebase-uid-mapping.js";
import { createFirebaseRtdbUidMappingReader } from "../src/firebase-rtdb-uid-mapping-reader.js";

const identity = Object.freeze({
  role: "driver",
  legacyNode: "drivers",
  legacyKey: "DRV_9876543210",
  phone: "9876543210"
});

const record = Object.freeze({ ...identity, uid: "firebase-uid-001" });

function createResolver(readRecord) {
  const readUidMappings = createFirebaseRtdbUidMappingReader({ readRecord });
  return createFirebaseUidMappingResolver({ readUidMappings });
}

test("composed RTDB reader and UID resolver return only the exact verified UID", async () => {
  let readPath;
  const resolve = createResolver(async path => {
    readPath = path;
    return record;
  });

  assert.deepEqual(await resolve(identity), {
    uid: "firebase-uid-001",
    role: "driver"
  });
  assert.equal(readPath, "authUidMappings/driver/drivers/4452565f39383736353433323130");
});

test("composed resolver denies a missing mapping without deriving a UID", async () => {
  const resolve = createResolver(async () => null);
  await assert.rejects(resolve(identity), { status: 403 });
});

test("composed resolver denies an RTDB record whose identity tuple was altered", async () => {
  const resolve = createResolver(async () => ({ ...record, phone: "9999999999" }));
  await assert.rejects(resolve(identity), { status: 403 });
});

test("composed resolver denies malformed mapping data and read outages", async () => {
  for (const readRecord of [
    async () => ({ ...record, uid: "not a valid uid" }),
    async () => { throw new Error("synthetic RTDB outage"); }
  ]) {
    const resolve = createResolver(readRecord);
    await assert.rejects(resolve(identity), { status: 403 });
  }
});

test("composed resolver rejects unsupported role-node pairs before RTDB access", async () => {
  let reads = 0;
  const resolve = createResolver(async () => {
    reads += 1;
    return record;
  });
  await assert.rejects(
    resolve({ ...identity, role: "worker", legacyNode: "drivers" }),
    { status: 403 }
  );
  assert.equal(reads, 0);
});
