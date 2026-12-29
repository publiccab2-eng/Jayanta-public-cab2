import test from "node:test";
import assert from "node:assert/strict";
import { createFirebaseRtdbUidMappingReader } from "../src/firebase-rtdb-uid-mapping-reader.js";

const identity = Object.freeze({
  role: "driver",
  legacyNode: "drivers",
  legacyKey: "DRV_9876543210",
  phone: "9876543210"
});

const record = Object.freeze({ ...identity, uid: "firebase-uid-001" });

test("reads one exact role-scoped mapping from the canonical server-owned path", async () => {
  let seenPath;
  const readUidMappings = createFirebaseRtdbUidMappingReader({
    readRecord: async path => { seenPath = path; return record; }
  });
  assert.deepEqual(await readUidMappings(identity), [record]);
  assert.equal(seenPath, "authUidMappings/driver/drivers/4452565f39383736353433323130");
});

test("returns no mapping when the canonical record is absent", async () => {
  const readUidMappings = createFirebaseRtdbUidMappingReader({
    readRecord: async () => null
  });
  assert.deepEqual(await readUidMappings(identity), []);
});

test("rejects records with mismatched role, node, key, phone or malformed UID", async () => {
  const variants = [
    { ...record, role: "customer" },
    { ...record, legacyNode: "partners" },
    { ...record, legacyKey: "DRV_other" },
    { ...record, phone: "9999999999" },
    { ...record, uid: "bad uid" },
    { ...record, uid: "" }
  ];
  for (const row of variants) {
    const readUidMappings = createFirebaseRtdbUidMappingReader({
      readRecord: async () => row
    });
    await assert.rejects(readUidMappings(identity), TypeError);
  }
});

test("rejects unsupported role/node combinations before database access", async () => {
  let reads = 0;
  const readUidMappings = createFirebaseRtdbUidMappingReader({
    readRecord: async () => { reads += 1; return record; }
  });
  await assert.rejects(
    readUidMappings({ ...identity, role: "worker", legacyNode: "drivers" }),
    TypeError
  );
  assert.equal(reads, 0);
});

test("propagates trusted database read failures for the resolver to deny", async () => {
  const readUidMappings = createFirebaseRtdbUidMappingReader({
    readRecord: async () => { throw new Error("synthetic RTDB outage"); }
  });
  await assert.rejects(readUidMappings(identity), /synthetic RTDB outage/);
});

test("requires a trusted server-side reader", () => {
  assert.throws(() => createFirebaseRtdbUidMappingReader({}), TypeError);
});
