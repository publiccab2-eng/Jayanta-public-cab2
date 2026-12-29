import test, { after } from "node:test";
import { readFile } from "node:fs/promises";
import { initializeTestEnvironment, assertFails } from "@firebase/rules-unit-testing";
import { ref as databaseRef, get, set } from "firebase/database";
import { ref as storageRef, getBytes, uploadBytes } from "firebase/storage";

const projectId = "demo-publiccab-security-rules";
const databaseRules = await readFile(new URL("../database.rules.json", import.meta.url), "utf8");
const env = await initializeTestEnvironment({
  projectId,
  database: { rules: databaseRules, host: "127.0.0.1", port: 9000 },
  storage: { host: "127.0.0.1", port: 9199 }
});

after(async () => {
  await env.cleanup();
});

for (const identity of ["unauthenticated", "authenticated"]) {
  test(`RTDB denies read and write for ${identity} clients`, async () => {
    const context = identity === "authenticated"
      ? env.authenticatedContext("synthetic-user-1")
      : env.unauthenticatedContext();
    const db = context.database();
    const target = databaseRef(db, "customers/synthetic-user-1/private-profile");
    await assertFails(get(target));
    await assertFails(set(target, { synthetic: true }));
  });

  test(`Storage denies read and write for ${identity} clients`, async () => {
    const context = identity === "authenticated"
      ? env.authenticatedContext("synthetic-user-1")
      : env.unauthenticatedContext();
    const storage = context.storage();
    const target = storageRef(storage, "customers/synthetic-user-1/private-document.txt");
    await assertFails(getBytes(target));
    await assertFails(uploadBytes(target, new Uint8Array([1, 2, 3])));
  });
}
