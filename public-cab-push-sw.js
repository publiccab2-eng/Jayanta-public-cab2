/* Public Cab Web Push Service Worker.
 * Keep notification content minimal; never place private trip, wallet, KYC or contact data here.
 */
const SW_VERSION = "public-cab-push-v1";
const DEFAULT_TITLE = "Public Cab";
const MAX_BODY_LENGTH = 240;

function safeText(value, maxLength) {
  if (typeof value !== "string") return "";
  let clean = "";
  for (const character of value) {
    const code = character.charCodeAt(0);
    if (code > 31 && code !== 127) clean += character;
  }
  return clean.trim().slice(0, maxLength);
}
function safeSameOriginUrl(value) {
  if (typeof value !== "string" || value.length > 2048) return "/";
  try {
    const url = new URL(value, self.location.origin);
    if (url.origin !== self.location.origin || !["https:", "http:"].includes(url.protocol)) return "/";
    return url.pathname + url.search + url.hash;
  } catch {
    return "/";
  }
}

self.addEventListener("install", event => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", event => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", event => {
  let message = {};
  try {
    const raw = event.data ? event.data.json() : {};
    if (raw && typeof raw === "object" && !Array.isArray(raw)) message = raw;
  } catch {
    message = {};
  }

  const title = safeText(message.title, 80) || DEFAULT_TITLE;
  const body = safeText(message.body, MAX_BODY_LENGTH) || "আপনার জন্য নতুন একটি নোটিফিকেশন আছে।";
  const tag = safeText(message.tag, 100) || SW_VERSION;
  const data = { url: safeSameOriginUrl(message.url) };
  const options = {
    body,
    tag,
    data,
    renotify: false,
    silent: false
  };
  if (typeof message.icon === "string") {
    const iconUrl = safeSameOriginUrl(message.icon);
    if (iconUrl !== "/") options.icon = iconUrl;
  }
  if (typeof message.badge === "string") {
    const badgeUrl = safeSameOriginUrl(message.badge);
    if (badgeUrl !== "/") options.badge = badgeUrl;
  }
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const targetPath = safeSameOriginUrl(event.notification.data?.url);
  const targetUrl = new URL(targetPath, self.location.origin).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of windows) {
      if (new URL(client.url).origin === self.location.origin) {
        if ("navigate" in client) await client.navigate(targetUrl);
        if ("focus" in client) return client.focus();
      }
    }
    return self.clients.openWindow(targetUrl);
  })());
});
