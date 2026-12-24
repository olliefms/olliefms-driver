import { OllieApiError, type OllieClient } from "@olliefms/sdk";

// Notifications on this device while the app is closed. The browser holds a subscription with its maker's
// push service, and the server is told of it. public/push.js shows what arrives.

/** Whose notifications this browser was asked to show, so that they come back by themselves for that person alone. */
export const PUSH_KEY = "olliefms-driver.push";

/** Who was asked about them here, once. After that the choice is under Alerts and More. */
export const ASKED_KEY = "olliefms-driver.asked-alerts";

/** The last alert this person dealt with on this phone: "person id". Later ones come up over the menu. */
export const NOTED_KEY = "olliefms-driver.noted-alert";

export function noted(me: string): number | undefined {
  const [who, id] = localStorage.getItem(NOTED_KEY)?.split(" ") ?? [];
  return who === me ? Number(id) || 0 : undefined;
}
/** Never back: another window may have read an older list. */
export const setNoted = (me: string, id: number) =>
  localStorage.setItem(NOTED_KEY, `${me} ${Math.max(id, noted(me) ?? 0)}`);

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

/** Brave calls itself Chrome, except here. */
const isBrave = () => "brave" in navigator;

/** The browser's own words say only that it was aborted. Brave ships with Google's push service off. */
const refused = () =>
  new Error(
    isBrave()
      ? `Brave couldn't reach its push service. In Brave's privacy settings, turn on "Use Google services for push messaging", restart Brave, then turn on alerts here again. Or use this app in Chrome.`
      : "This browser can't reach its push service. Try again, or use this app in another browser.",
  );

async function subscribe(client: OllieClient, key: string) {
  const worker = await navigator.serviceWorker.ready;
  // Told apart from a server that is slow, which `late` is for.
  const made = await Promise.race([
    worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) }),
    new Promise<never>((_, reject) => setTimeout(() => reject(refused()), LONGEST - 5_000)),
  ]).catch((e: unknown) => {
    throw (e as Partial<DOMException> | undefined)?.name === "AbortError" ? refused() : e;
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

/** The longest the browser's push service, or the server, may keep the next one waiting. */
const LONGEST = 20_000;
const late = () =>
  new Promise<never>((_, reject) =>
    setTimeout(() => reject(new Error("Turning on alerts took too long. Try again.")), LONGEST),
  );

/** One at a time, in every window of the app: none may undo what another has half done. */
function alone<T>(work: () => Promise<T>): Promise<T> {
  const timed = () => Promise.race([work(), late()]);
  if (!navigator.locks) return timed();
  return navigator.locks.request("olliefms-driver.push", { signal: AbortSignal.timeout(2 * LONGEST) }, timed);
}

/** Whether this person wanted them here, which they may have lost since. */
export const wantsPush = (me: string) => localStorage.getItem(PUSH_KEY) === me;

/** Turns them on here. The browser asks the person first, which it allows only right after a press. */
export async function turnOn(client: OllieClient, me: string, key: string): Promise<PushState> {
  const answer = await Notification.requestPermission();
  if (answer !== "granted") return answer === "denied" ? "blocked" : "off";
  return alone(async (): Promise<PushState> => {
    const old = await held();
    if (old && !madeWith(old, key)) await old.unsubscribe();
    await subscribe(client, key);
    localStorage.setItem(PUSH_KEY, me);
    return "on";
  });
}

export async function turnOff(client: OllieClient) {
  localStorage.removeItem(PUSH_KEY);
  await dropPush(client);
}

/**
 * Stops them here. Without the server it still works: the push service then tells it that this browser is gone. It
 * doesn't wait its turn: whoever has it looks at PUSH_KEY again before it leaves a subscription behind.
 */
export async function dropPush(client?: OllieClient): Promise<void> {
  const work = async () => {
    const subscription = await held();
    if (!subscription) return;
    const { endpoint } = subscription;
    await subscription.unsubscribe();
    if (!client) return;
    const mine = (await client.push.list()).items.find((item) => item.endpoint === endpoint);
    if (mine) await client.push.unsubscribe(mine.id);
  };
  // Signing out must not wait on this.
  await Promise.race([work(), late()]).catch(() => {});
}

/** With nobody signed in: a sign-out cut short may have left the last person's alerts on. */
export async function dropLeft() {
  if (!localStorage.getItem(PUSH_KEY)) await dropPush();
}

/** When an alert last reached this phone, as public/push.js noted it. */
export async function lastCame(): Promise<number | undefined> {
  const kept = await globalThis.caches?.match("/last-alert").catch(() => undefined);
  return (kept && Number(await kept.text())) || undefined;
}

/** Shows one made here. Where it stays away, the phone's own settings hide them. */
export async function showTest() {
  const worker = await navigator.serviceWorker.ready;
  await worker.showNotification("Test alert", { icon: "/icon-192.png", badge: "/badge-96.png", tag: "test" });
}

/** Takes the phone's own copy of an alert away once it was dealt with in the app. */
export async function closeShown(dealt: (id: number) => boolean) {
  try {
    for (const shown of (await (await registration())?.getNotifications?.()) ?? [])
      if (dealt(Number(shown.data?.id))) shown.close();
  } catch {
    // It stays until it is swiped away.
  }
}

/** Takes away what is still shown on this device, and the number on the app's icon: the next person may be another. */
export async function clearShown() {
  try {
    await globalThis.caches?.delete("alerts");
    await navigator.clearAppBadge?.();
    for (const shown of (await (await registration())?.getNotifications?.()) ?? []) shown.close();
  } catch {
    // Signing out must not wait on this.
  }
}

/** Whenever the app comes into view: puts right what the browser, the server or another person changed since. */
export const keepPush = (client: OllieClient, me: string) =>
  alone(async () => {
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
    }
    // The server drops an address that the push service calls dead. The driver still wants them, so: a new one.
    await subscription?.unsubscribe();
    if (!wantsPush(me)) return;
    await subscribe(client, key);
    // Signed out or turned off meanwhile.
    if (!wantsPush(me)) await dropPush(client);
  });

/** This browser's, or the one that said `agent` of itself. */
export const browserName = (agent?: string): string | undefined =>
  agent === undefined && isBrave() ? "Brave" : nameIn(agent ?? navigator.userAgent);

const nameIn = (agent: string): string | undefined =>
  (/Edg/.test(agent) && "Edge") ||
  (/OPR|Opera/.test(agent) && "Opera") ||
  (/SamsungBrowser/.test(agent) && "Samsung Internet") ||
  (/Firefox|FxiOS/.test(agent) && "Firefox") ||
  (/Chrome|CriOS/.test(agent) && "Chrome") ||
  (/Safari/.test(agent) && "Safari") ||
  undefined;

/** "Chrome on Windows", from what a browser says of itself. */
export function deviceName(agent: string | null): string {
  if (!agent) return "A device";
  const browser = browserName(agent) ?? "A browser";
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
