const EVENT_POLICIES = Object.freeze({
  "driver.registration.submitted": Object.freeze({ roles: ["driver"], audience: "account" }),
  "driver.registration.approved": Object.freeze({ roles: ["driver"], audience: "account" }),
  "driver.registration.rejected": Object.freeze({ roles: ["driver"], audience: "account" }),
  "booking.created": Object.freeze({ roles: ["driver"], audience: "online-eligible-exact-category" }),
  "booking.accepted": Object.freeze({ roles: ["customer"], audience: "booking-customer" }),
  "booking.cancelled": Object.freeze({ roles: ["customer", "driver"], audience: "booking-participants" }),
  "booking.completed": Object.freeze({ roles: ["customer", "driver"], audience: "booking-participants" }),
  "wallet.payment.reviewed": Object.freeze({ roles: ["driver"], audience: "account" }),
  "subscription.payment.reviewed": Object.freeze({ roles: ["driver", "serviceprovider"], audience: "account" }),
  "application.status.changed": Object.freeze({ roles: ["driver", "serviceprovider", "manager", "worker"], audience: "account" }),
  "support.reply.created": Object.freeze({ roles: ["customer", "driver", "serviceprovider", "manager", "worker"], audience: "account" }),
  "company.notice.published": Object.freeze({ roles: ["customer", "driver", "serviceprovider", "manager", "worker"], audience: "explicit-segment" })
});

const COMPANY_SENDER_ROLES = new Set(["admin"]);
const VALID_ROLES = new Set(["customer", "driver", "serviceprovider", "manager", "worker"]);

function fail(message) {
  const error = new Error(message);
  error.name = "NotificationPolicyError";
  error.status = 403;
  return error;
}

function safeText(value, max) {
  return typeof value === "string" && value.trim().length > 0 &&
    value.trim().length <= max && !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(value);
}

/** Resolve policy metadata only; actual recipient lookup must use trusted server data. */
export function getAutomaticNotificationPolicy(eventType) {
  if (typeof eventType !== "string" || !Object.hasOwn(EVENT_POLICIES, eventType)) {
    throw fail("Notification event is not registered.");
  }
  const policy = EVENT_POLICIES[eventType];
  return Object.freeze({ eventType, roles: Object.freeze([...policy.roles]), audience: policy.audience });
}

/**
 * New booking recipients are filtered against server-resolved driver state.
 * The caller must pass records fetched by trusted server code, never browser
 * supplied candidates. Exact category and online/eligibility checks are mandatory.
 */
export function selectNewBookingDriverRecipients({ booking, candidates }) {
  if (!booking || !safeText(booking.vehicleCategory, 64) || !Array.isArray(candidates)) {
    throw fail("Booking recipient context is invalid.");
  }
  const seen = new Set();
  return candidates.filter(driver => {
    if (!driver || driver.role !== "driver" || driver.status !== "active" ||
        driver.online !== true || driver.eligible !== true ||
        driver.vehicleCategory !== booking.vehicleCategory ||
        typeof driver.uid !== "string" || !driver.uid || seen.has(driver.uid)) return false;
    seen.add(driver.uid);
    return true;
  }).map(driver => Object.freeze({ uid: driver.uid, role: "driver" }));
}

/** Company broadcast targeting is limited to explicit, validated recipient roles. */
export function authorizeManualNotification({ sender, targetRoles, title, body }) {
  if (!sender || !COMPANY_SENDER_ROLES.has(sender.role) ||
      !Array.isArray(targetRoles) || targetRoles.length === 0 ||
      !safeText(title, 80) || !safeText(body, 500)) throw fail("Manual notification is not authorized.");
  const unique = [...new Set(targetRoles)];
  if (unique.length !== targetRoles.length || unique.some(role => !VALID_ROLES.has(role))) {
    throw fail("Manual notification audience is invalid.");
  }
  return Object.freeze({ senderUid: sender.uid, targetRoles: Object.freeze(unique) });
}

export const REGISTERED_NOTIFICATION_EVENTS = Object.freeze(Object.keys(EVENT_POLICIES));
