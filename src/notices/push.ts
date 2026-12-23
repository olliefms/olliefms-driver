import { OllieApiError, type OllieClient } from "@olliefms/sdk";

// Notifications on this device while the app is closed. The browser holds a subscription with its maker's
// push service, and the server is told of it. public/push.js shows what arrives.

/** Whose notifications this browser was asked to show, so that they come back by themselves for that person alone. */
export const PUSH_KEY = "olliefms-driver.push";

/** Who was asked about them here, once. After that the choice is under Alerts and More. */
export const ASKED_KEY = "olliefms-driver.asked-alerts";

export type PushState =
  | "on"
  | "off"
  /** The person, or whoever set up the device, told the browser no. Only its own settings undo that. */
  | "blocked"
  /** An iPhone or iPad shows them only for an app on its Home Screen. */
  | "install"
  | "unable";

const registration = async () => (await navigator.serviceWorker?.getRegistration()) ?? undefined;
const held = async () => (await (await registration())?.pushManager?.getSubscription()) ?? undefined;

export async function pushState(me: string): Promise<PushState> {
  const apple =
    /iPhone|iPad/.test(navigator.userAgent) ||
    (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  if (apple && !matchMedia("(display-mode: standalone)").matches) return "install";
  if (!("PushManager" in window) || !("Notification" in window) || !(await registration())) return "unable";
  if (Notification.permission === "denied") return "blocked";
  return localStorage.getItem(PUSH_KEY) === me && (await held()) ? "on" : "off";
}

/** Which of the person's devices this one is, as the server knows it. */
export const thisDevice = async (): Promise<string | null> => (await held())?.endpoint ?? null;

/** The server's key, or null where whoever runs the server hasn't turned push on. */
export async function pushKey(client: OllieClient): Promise<string | null> {
  try {
    return (await client.push.key()).publicKey;
  } catch (e) {
    if (e instanceof OllieApiError && e.code === "push-off") return null;
    throw e;
  }
}

const bytes = (key: string) =>
  Uint8Array.from(atob(key.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));

const madeWith = (subscription: PushSubscription, key: string) => {
  const used = subscription.options.applicationServerKey;
  const wanted = bytes(key);
  if (!used) return false;
  const has = new Uint8Array(used);
  return has.length === wanted.length && has.every((byte, i) => byte === wanted[i]);
};

async function subscribe(client: OllieClient, key: string) {
  const worker = await navigator.serviceWorker.ready;
  const made = await worker.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: bytes(key),
  });
  const { endpoint, keys } = made.toJSON();
  try {
    await client.push.subscribe({
      endpoint: endpoint ?? "",
      keys: { p256dh: keys?.p256dh ?? "", auth: keys?.auth ?? "" },
    });
  } catch (e) {
    await made.unsubscribe();
    throw e;
  }
}

/** Turns them on here. The browser asks the person first, which it allows only right after a press. */
export async function turnOn(client: OllieClient, me: string, key: string): Promise<PushState> {
  const answer = await Notification.requestPermission();
  if (answer !== "granted") return answer === "denied" ? "blocked" : "off";
  const old = await held();
  if (old && !madeWith(old, key)) await old.unsubscribe();
  await subscribe(client, key);
  localStorage.setItem(PUSH_KEY, me);
  return "on";
}

export async function turnOff(client: OllieClient) {
  localStorage.removeItem(PUSH_KEY);
  await dropPush(client);
}

/** Stops them here. Without the server it still works: the push service then tells it that this browser is gone. */
export async function dropPush(client?: OllieClient) {
  try {
    const subscription = await held();
    if (!subscription) return;
    const { endpoint } = subscription;
    await subscription.unsubscribe();
    if (!client) return;
    const mine = (await client.push.list()).items.find((item) => item.endpoint === endpoint);
    if (mine) await client.push.unsubscribe(mine.id);
  } catch {
    // Signing out must not wait on this.
  }
}

/** Takes away what is still shown on this device, and the number on the app's icon: the next person may be another. */
export async function clearShown() {
  try {
    await navigator.clearAppBadge?.();
    for (const shown of (await (await registration())?.getNotifications?.()) ?? []) shown.close();
  } catch {
    // Signing out must not wait on this.
  }
}

/** At each opening: puts right what the browser, the server or another person changed since. */
export async function keepPush(client: OllieClient, me: string) {
  const wanted = localStorage.getItem(PUSH_KEY);
  const subscription = await held();
  if (wanted !== me) {
    if (wanted) {
      localStorage.removeItem(PUSH_KEY);
      await clearShown();
    }
    await subscription?.unsubscribe();
    return;
  }
  if (!(await registration()) || Notification.permission !== "granted") return;
  const key = await pushKey(client);
  if (!key) return;
  if (subscription && madeWith(subscription, key)) {
    const { items } = await client.push.list();
    if (items.some(({ endpoint }) => endpoint === subscription.endpoint)) return;
    // Taken off the list from another device: this one was to stop.
    localStorage.removeItem(PUSH_KEY);
    await subscription.unsubscribe();
    return;
  }
  await subscription?.unsubscribe();
  await subscribe(client, key);
}

/** "Chrome on Windows", from what a browser says of itself. */
export function deviceName(agent: string | null): string {
  if (!agent) return "A device";
  const browser =
    (/Edg/.test(agent) && "Edge") ||
    (/OPR|Opera/.test(agent) && "Opera") ||
    (/SamsungBrowser/.test(agent) && "Samsung Internet") ||
    (/Firefox|FxiOS/.test(agent) && "Firefox") ||
    (/Chrome|CriOS/.test(agent) && "Chrome") ||
    (/Safari/.test(agent) && "Safari") ||
    "A browser";
  const system =
    (/iPhone/.test(agent) && "iPhone") ||
    (/iPad/.test(agent) && "iPad") ||
    (/Android/.test(agent) && "Android") ||
    (/Windows/.test(agent) && "Windows") ||
    (/CrOS/.test(agent) && "a Chromebook") ||
    (/Mac OS/.test(agent) && "a Mac") ||
    (/Linux/.test(agent) && "Linux");
  return system ? `${browser} on ${system}` : browser;
}
