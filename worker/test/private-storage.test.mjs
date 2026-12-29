import test from "node:test";
import assert from "node:assert/strict";
import {
  uploadPrivateObject,
  createPrivateDownloadUrl,
  deletePrivateObject
} from "../src/private-storage.js";

const env = {
  SUPABASE_URL: "https://ylusaxhovoagccdoaymk.supabase.co",
  SUPABASE_SERVICE_ROLE_KEY: "synthetic-test-secret"
};
const actor = { uid: "synthetic-driver-01", role: "driver" };
const recordRef = { tripId: "synthetic-trip-01" };
const pngBytes = new Uint8Array([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,0x00]);
const allowed = async ({ action }) => ({
  allowed: true,
  objectPath: "driver/synthetic-driver-01/trips/synthetic-trip-01/proof.png",
  action
});

test("uploads only after server authorization and sends the private service credential server-side", async () => {
  const originalFetch = globalThis.fetch;
  let request;
  globalThis.fetch = async (url, init) => {
    request = { url, init };
    return new Response(JSON.stringify({ Key: "private" }), { status: 200 });
  };
  try {
    const result = await uploadPrivateObject({
      env, actor, recordRef, file: pngBytes,
      contentType: "image/png", authorizeFileAccess: allowed
    });
    assert.equal(result.bucket, "private-documents");
    assert.equal(result.objectPath, "driver/synthetic-driver-01/trips/synthetic-trip-01/proof.png");
    assert.match(request.url, /\/storage\/v1\/object\/private-documents\//);
    assert.equal(request.init.headers.Authorization, "Bearer synthetic-test-secret");
    assert.equal(request.init.headers["x-upsert"], "false");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("refuses upload when ownership authorization denies access", async () => {
  const originalFetch = globalThis.fetch;
  let called = false;
  globalThis.fetch = async () => { called = true; return new Response(null, { status: 200 }); };
  try {
    await assert.rejects(uploadPrivateObject({
      env, actor, recordRef, file: pngBytes,
      contentType: "image/png",
      authorizeFileAccess: async () => ({ allowed: false })
    }), { status: 403 });
    assert.equal(called, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("rejects unsupported MIME types, oversized files, and unsafe authorized paths", async () => {
  await assert.rejects(uploadPrivateObject({
    env, actor, recordRef, file: pngBytes,
    contentType: "text/html", authorizeFileAccess: allowed
  }), TypeError);
  await assert.rejects(uploadPrivateObject({
    env, actor, recordRef, file: new Uint8Array(10 * 1024 * 1024 + 1),
    contentType: "image/png", authorizeFileAccess: allowed
  }), RangeError);
  await assert.rejects(uploadPrivateObject({
    env, actor, recordRef, file: pngBytes,
    contentType: "image/png",
    authorizeFileAccess: async () => ({ allowed: true, objectPath: "../escape" })
  }), TypeError);
});

test("creates a short-lived signed download URL only after authorization", async () => {
  const originalFetch = globalThis.fetch;
  let request;
  globalThis.fetch = async (url, init) => {
    request = { url, init };
    return new Response(JSON.stringify({
      signedURL: "/storage/v1/object/sign/private-documents/private-file?token=synthetic"
    }), { status: 200 });
  };
  try {
    const result = await createPrivateDownloadUrl({
      env, actor, recordRef, expiresInSeconds: 90, authorizeFileAccess: allowed
    });
    assert.equal(result.expiresInSeconds, 90);
    assert.match(result.url, /^https:\/\/ylusaxhovoagccdoaymk\.supabase\.co\/storage\/v1\/object\/sign\//);
    assert.equal(JSON.parse(request.init.body).expiresIn, 90);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("rejects unsafe signed URL origins and excessive expiry", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({
    signedURL: "https://attacker.example/steal"
  }), { status: 200 });
  try {
    await assert.rejects(createPrivateDownloadUrl({
      env, actor, recordRef, expiresInSeconds: 301, authorizeFileAccess: allowed
    }), RangeError);
    await assert.rejects(createPrivateDownloadUrl({
      env, actor, recordRef, expiresInSeconds: 60, authorizeFileAccess: allowed
    }), /unexpected signed URL/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("deletes only the path returned by the server authorization function", async () => {
  const originalFetch = globalThis.fetch;
  let request;
  globalThis.fetch = async (url, init) => {
    request = { url, init };
    return new Response(null, { status: 204 });
  };
  try {
    const result = await deletePrivateObject({
      env, actor, recordRef, authorizeFileAccess: allowed
    });
    assert.equal(result.deleted, true);
    assert.deepEqual(JSON.parse(request.init.body), {
      prefixes: ["driver/synthetic-driver-01/trips/synthetic-trip-01/proof.png"]
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("rejects declared image type when file signature does not match", async () => {
  await assert.rejects(uploadPrivateObject({
    env, actor, recordRef, file: new Uint8Array([1, 2, 3]),
    contentType: "image/png", authorizeFileAccess: allowed
  }), /does not match/);
});
