import test from "node:test";
import assert from "node:assert/strict";
import { authorizeOwnPushSubscription, PUSH_SUBSCRIPTION_ROLES, PUSH_SUBSCRIPTION_PERMISSIONS } from "../src/push-subscription-permission-policy.js";

test("allows each supported role to manage only its own push subscriptions", () => {
  for (const role of PUSH_SUBSCRIPTION_ROLES) {
    for (const permission of PUSH_SUBSCRIPTION_PERMISSIONS) {
      assert.equal(authorizeOwnPushSubscription({ role, permission, isOwner: true }), true);
    }
  }
});

test("denies cross-account subscription access even for company staff", () => {
  for (const role of PUSH_SUBSCRIPTION_ROLES) {
    assert.equal(authorizeOwnPushSubscription({
      role, permission: "push.subscription.read", isOwner: false, allowCrossOwner: true
    }), false);
  }
});

test("denies unknown roles and arbitrary permission names", () => {
  assert.equal(authorizeOwnPushSubscription({
    role: "unknown", permission: "push.subscription.read", isOwner: true
  }), false);
  assert.equal(authorizeOwnPushSubscription({
    role: "driver", permission: "admin.all", isOwner: true
  }), false);
});

test("denies missing ownership and malformed policy context", () => {
  assert.equal(authorizeOwnPushSubscription({
    role: "driver", permission: "push.subscription.write"
  }), false);
  assert.equal(authorizeOwnPushSubscription({
    role: "driver", permission: "push.subscription.write", isOwner: true, allowCrossOwner: true
  }), false);
});
