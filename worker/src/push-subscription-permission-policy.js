const SUBSCRIPTION_ROLES = new Set([
  "customer",
  "driver",
  "serviceprovider",
  "worker",
  "partner",
  "manager",
  "admin"
]);

const OWN_DEVICE_PERMISSIONS = new Set([
  "push.subscription.read",
  "push.subscription.write",
  "push.subscription.delete"
]);

/**
 * Fixed least-privilege policy for a user's own push-device subscriptions.
 * Cross-account access is never permitted here, including for company staff.
 * Manual notification broadcasts require a separate policy and route.
 */
export function authorizeOwnPushSubscription({ role, permission, isOwner, allowCrossOwner = false }) {
  return SUBSCRIPTION_ROLES.has(role) &&
    OWN_DEVICE_PERMISSIONS.has(permission) &&
    isOwner === true &&
    allowCrossOwner === false;
}

export const PUSH_SUBSCRIPTION_ROLES = Object.freeze([...SUBSCRIPTION_ROLES]);
export const PUSH_SUBSCRIPTION_PERMISSIONS = Object.freeze([...OWN_DEVICE_PERMISSIONS]);
