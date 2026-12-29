import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../../public-cab-push-sw.js", import.meta.url), "utf8");

function harness(overrides = {}) {
  const listeners = new Map();
  const calls = { shown: [], navigated: [], opened: [], closed: 0, claimed: 0, skipped: 0 };
  const clients = overrides.clients || [];
  const self = {
    location: { origin: "https://publiccab.example" },
    addEventListener: (name, handler) => listeners.set(name, handler),
    skipWaiting: async () => { calls.skipped += 1; },
    clients: {
      claim: async () => { calls.claimed += 1; },
      matchAll: async () => clients,
      openWindow: async url => { calls.opened.push(url); return { url }; }
    },
    registration: {
      showNotification: async (title, options) => { calls.shown.push({ title, options }); }
    }
  };
  vm.runInNewContext(source, { self, URL, console });
  return { listeners, calls };
}

test("push event displays a bounded Public Cab notification", async () => {
  const { listeners, calls } = harness();
  let waited;
  listeners.get("push")({
    data: { json: () => ({
      title: "Public Cab — Booking",
      body: "আপনার বুকিং আপডেট হয়েছে",
      tag: "booking_123",
      url: "/customer/history"
    }) },
    waitUntil: promise => { waited = promise; }
  });
  await waited;
  assert.equal(calls.shown.length, 1);
  assert.equal(calls.shown[0].title, "Public Cab — Booking");
  assert.equal(calls.shown[0].options.tag, "booking_123");
  assert.equal(calls.shown[0].options.data.url, "/customer/history");
  assert.equal(calls.shown[0].options.renotify, false);
});

test("malformed payload falls back to generic, privacy-safe text", async () => {
  const { listeners, calls } = harness();
  let waited;
  listeners.get("push")({
    data: { json: () => { throw new Error("bad payload"); } },
    waitUntil: promise => { waited = promise; }
  });
  await waited;
  assert.equal(calls.shown[0].title, "Public Cab");
  assert.equal(calls.shown[0].options.body, "আপনার জন্য নতুন একটি নোটিফিকেশন আছে।");
  assert.equal(calls.shown[0].options.data.url, "/");
});

test("external notification destinations are rejected", async () => {
  const { listeners, calls } = harness();
  let waited;
  listeners.get("push")({
    data: { json: () => ({ title: "Public Cab", body: "Notice", url: "https://attacker.example/steal" }) },
    waitUntil: promise => { waited = promise; }
  });
  await waited;
  assert.equal(calls.shown[0].options.data.url, "/");
});

test("notification click focuses an existing same-origin window and navigates safely", async () => {
  const client = {
    url: "https://publiccab.example/",
    navigate: async url => { calls.navigated.push(url); },
    focus: async () => ({ focused: true })
  };
  const { listeners, calls } = harness({ clients: [client] });
  let waited;
  listeners.get("notificationclick")({
    notification: { data: { url: "/driver/orders" }, close: () => { calls.closed += 1; } },
    waitUntil: promise => { waited = promise; }
  });
  await waited;
  assert.equal(calls.closed, 1);
  assert.deepEqual(calls.navigated, ["https://publiccab.example/driver/orders"]);
  assert.equal(calls.opened.length, 0);
});

test("notification click opens a window when no same-origin window exists", async () => {
  const { listeners, calls } = harness({ clients: [{ url: "https://other.example/" }] });
  let waited;
  listeners.get("notificationclick")({
    notification: { data: { url: "/support" }, close: () => {} },
    waitUntil: promise => { waited = promise; }
  });
  await waited;
  assert.deepEqual(calls.opened, ["https://publiccab.example/support"]);
});
