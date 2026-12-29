import test from "node:test";
import assert from "node:assert/strict";
import { getAutomaticNotificationPolicy, selectNewBookingDriverRecipients, authorizeManualNotification } from "../src/notification-policy.js";

test("only registered automatic events return policy metadata", () => {
  const policy = getAutomaticNotificationPolicy("booking.completed");
  assert.deepEqual(policy.roles, ["customer", "driver"]);
  assert.equal(policy.audience, "booking-participants");
  assert.throws(() => getAutomaticNotificationPolicy("page.opened"), { name: "NotificationPolicyError" });
  assert.throws(() => getAutomaticNotificationPolicy("anything"), { name: "NotificationPolicyError" });
});

test("new booking targets only active, eligible, online exact-category drivers", () => {
  const candidates = [
    { uid: "a", role: "driver", status: "active", online: true, eligible: true, vehicleCategory: "bike" },
    { uid: "b", role: "driver", status: "active", online: false, eligible: true, vehicleCategory: "bike" },
    { uid: "c", role: "driver", status: "active", online: true, eligible: true, vehicleCategory: "car" },
    { uid: "d", role: "driver", status: "pending", online: true, eligible: true, vehicleCategory: "bike" },
    { uid: "e", role: "driver", status: "active", online: true, eligible: false, vehicleCategory: "bike" },
    { uid: "a", role: "driver", status: "active", online: true, eligible: true, vehicleCategory: "bike" },
    { uid: "f", role: "customer", status: "active", online: true, eligible: true, vehicleCategory: "bike" }
  ];
  assert.deepEqual(selectNewBookingDriverRecipients({
    booking: { vehicleCategory: "bike" }, candidates
  }), [{ uid: "a", role: "driver" }]);
});

test("rejects invalid booking targeting context", () => {
  assert.throws(() => selectNewBookingDriverRecipients({ booking: {}, candidates: [] }),
    { name: "NotificationPolicyError" });
  assert.throws(() => selectNewBookingDriverRecipients({ booking: { vehicleCategory: "bike" }, candidates: null }),
    { name: "NotificationPolicyError" });
});

test("manual send requires company sender and explicit valid roles and bounded text", () => {
  const result = authorizeManualNotification({
    sender: { uid: "company-user", role: "admin" },
    targetRoles: ["customer", "driver"],
    title: "Public Cab update",
    body: "A new service update is available."
  });
  assert.deepEqual(result.targetRoles, ["customer", "driver"]);
  for (const input of [
    { sender: { uid: "x", role: "driver" }, targetRoles: ["customer"], title: "t", body: "b" },
    { sender: { uid: "x", role: "admin" }, targetRoles: ["root"], title: "t", body: "b" },
    { sender: { uid: "x", role: "admin" }, targetRoles: ["customer", "customer"], title: "t", body: "b" },
    { sender: { uid: "x", role: "admin" }, targetRoles: ["customer"], title: "", body: "b" }
  ]) assert.throws(() => authorizeManualNotification(input), { name: "NotificationPolicyError" });
});
