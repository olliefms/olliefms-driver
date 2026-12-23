// Part of the service worker: shows what the server sends while the app is closed, and opens it.

self.addEventListener("push", (event) => {
  let sent = {};
  try {
    sent = event.data.json();
  } catch {
    // Browsers insist that something is shown for every message.
  }
  // For More, where it tells an alert that never came from one that the phone didn't show.
  const noted = self.caches
    ?.open("alerts")
    .then((kept) => kept.put("/last-alert", new Response(`${Date.now()}`)))
    .catch(() => {});
  const shown = self.registration.showNotification(sent.title || "Something new in the app", {
    body: sent.body || "",
    icon: "/icon-192.png",
    badge: "/badge-96.png",
    // The same one sent twice shows once.
    tag: sent.id ? `notice-${sent.id}` : "notice",
    requireInteraction: sent.urgency === "high",
    data: sent,
  });
  event.waitUntil(Promise.all([shown, noted]));
});

/** Asks an open page to go there. It answers only when nothing half filled in would be lost. */
function goes(page, path) {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => resolve(true);
    setTimeout(() => resolve(false), 700);
    page.postMessage({ open: path }, [port2]);
  });
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const { id, path, selfPath, entityKind, entityId } = event.notification.data ?? {};
  // `path` is the office's page. Where a driver has another, `selfPath` is that.
  const asked = new URLSearchParams();
  for (const [name, value] of Object.entries({ id, path: selfPath ?? path, kind: entityKind, of: entityId }))
    if (value) asked.set(name, value);
  const to = `/open?${asked}`;
  event.waitUntil(
    (async () => {
      const pages = await self.clients.matchAll({ type: "window" });
      const page = pages.find(({ focused }) => focused) ?? pages[0];
      if (page && (await goes(page, to))) await page.focus().catch(() => {});
      else await self.clients.openWindow(to);
    })(),
  );
});
