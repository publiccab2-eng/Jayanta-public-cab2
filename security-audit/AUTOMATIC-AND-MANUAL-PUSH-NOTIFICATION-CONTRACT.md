# Public Cab automatic and manual push-notification requirements

Status: implementation contract for the fresh candidate; not a claim that push delivery is already operational.
Branch: `fresh-firebase-auth-worker`

## Verified current-source position

The three panel HTML files contain notification bell / in-app notification UI and call `Notification.requestPermission()` in a user-interaction path. The current branch does not yet contain a verified Web Push service-worker registration, Push API subscription lifecycle, backend push sender, or Company Panel manual push composer/API. A browser permission prompt alone is not Web Push delivery. The existing bell/in-app notification view must be preserved and connected to the new delivery system.

## Required delivery modes

1. **Automatic event notifications:** important user-visible workflow events produce a notification for the correct role and account. Examples include driver registration submitted/approved/rejected; new eligible category-matched booking for an online driver; booking accepted/cancelled/completed; customer/driver status changes; wallet payment submitted/approved/rejected; subscription payment and expiry/renewal decisions; service-provider/manager/worker application and approval events; job application status and new relevant job announcements; complaints/support replies; and company notices. Each event must have an explicit event definition, recipient policy, message template and deep-link destination. Never notify unrelated roles or other users.
2. **Manual Company Panel send:** authorized company staff can compose and send a branded Public Cab notification to all opted-in subscribers or a precisely selected role, group, segment, or individual. Provide title, message, optional safe in-app destination, preview, confirmation and delivery summary. No public or client-side ability to send.
3. **In-app notification inbox:** keep persistent per-account notification history and unread badge. Store only the minimum required data; enforce server-side role and account ownership. Manual and automatic events should appear in the inbox as well as OS/browser push where the user has an active subscription.

## Web Push implementation constraints

- Use standards-based Web Push with VAPID and a service worker; keep the private VAPID key and all sending credentials server-only. Do not treat an unverified existing string in old source as a VAPID key or credential.
- Free-tier-only. Do not add a paid push provider, payment card requirement, Firebase Cloud Messaging dependency, or paid app-push service.
- Ask permission only after a clear user action; explain the benefit. Persist one subscription per device/browser and support unsubscribe, refresh, invalid endpoint cleanup and multiple devices per account.
- Delivery is best-effort and can only reach devices that have granted permission and an active subscription. Never claim delivery to unsubscribed, denied, offline or unsupported devices.
- Foreground: show the in-app alert/ringtone where appropriate; do not also send a duplicate OS push for the same event. Background: send OS/browser push with Public Cab branding and supported sound behavior. Respect browser/OS limitations; sound cannot be forced on every platform.
- For new booking alerts, enforce the existing rule: only Online, eligible drivers with an exact matching vehicle category receive the alert. No offline or cross-category alerts. Deduplicate across foreground/background and retries.
- Use event IDs/idempotency keys, bounded retries, rate limits, delivery receipts where supported, and dead-endpoint cleanup. Prevent duplicate notification storms.
- Notification text and payload must not reveal confidential fare breakdowns, KYC data, passwords, wallet internals, private messages, or another user's personal details. Deep links must re-check authentication and authorization.
- All user-facing branding says “Public Cab”; never show “Admin”. Use “Public Cab Team” where a sender label is needed.

## Event-to-recipient policy and security

A server-owned event registry maps each event to allowed recipient role(s), account/segment resolver, template and destination. The caller cannot supply arbitrary role targets or account IDs without authorization. Company Panel manual targeting must be checked server-side and audited. Do not send notifications merely because a UI page was opened; use meaningful workflow events and explicit opt-in. Page-open / login notifications, if required for a particular workflow, should be a private in-app activity event or a configurable user alert—not a global broadcast.

## Delivery phases and acceptance criteria

1. Define event registry, recipient policies and privacy-safe templates.
2. Implement subscription API and private server-side storage for VAPID key/subscriptions.
3. Implement Web Push sender and service worker with foreground/background dedupe.
4. Connect each workflow event to an idempotent notification event.
5. Add authorized Company Panel manual composer and delivery/audit history.
6. Test each role, category, foreground/background, denied permission, expired endpoint, duplicate retries, unauthorized targeting and cross-account isolation in emulators/mocks.
7. Only after tests and explicit user authorization, consider production configuration/deployment.

## Current limitation

No production push subscription, VAPID secret, service-worker deployment, manual send UI, notification event route, or live delivery has been configured by this work. No live accounts, subscriptions, production rules or deployed services were changed.
