import { readFileSync } from "node:fs";
import type { OllieClient } from "@olliefms/sdk";
import { expect, it, vi } from "vitest";
import { arrived, type Notice } from "../src/notices/model.js";
import {
  browserName,
  dropLeft,
  dropPush,
  keepPush,
  noted,
  PUSH_KEY,
  setNoted,
  turnOn,
} from "../src/notices/push.js";

/** Presses an alert with the app closed, and gives the address it opens. */
async function pressed(data: object): Promise<string> {
  const listeners: Record<string, (event: object) => void> = {};
  const openWindow = vi.fn(async (_: string) => null);
  const self = {
    addEventListener: (type: string, listener: (event: object) => void) => {
      listeners[type] = listener;
    },
    clients: { matchAll: async () => [], openWindow },
  };
  new Function("self", readFileSync("public/push.js", "utf8"))(self);
  let done: Promise<unknown> | undefined;
  listeners.notificationclick?.({
    notification: { data, close: () => {} },
    waitUntil: (work: Promise<unknown>) => {
      done = work;
    },
  });
  await done;
  return openWindow.mock.calls[0]?.[0] ?? "";
}

it("opens the driver's own page where the server names one, else the usual one", async () => {
  const path = (to: string) => new URLSearchParams(to.split("?")[1]).get("path");
  expect(path(await pressed({ id: 7, path: "/drivers/x", selfPath: "/me/driver" }))).toBe("/me/driver");
  expect(path(await pressed({ id: 7, path: "/trips/x" }))).toBe("/trips/x");
});

it("counts as arrived what is unread and later than the last one dealt with", () => {
  const list = [
    { id: 9, readAt: null },
    { id: 8, readAt: "2026-12-23T17:00:00Z" },
    { id: 7, readAt: null },
    { id: 5, readAt: null },
  ] as Notice[];
  expect(arrived(list, 5).map(({ id }) => id)).toEqual([9, 7]);
  expect(arrived(undefined, 5)).toEqual([]);
});

/** A browser and a server that hold push subscriptions. `slow` holds up the server's key. */
function phone({ slow = Promise.resolve() }: { slow?: Promise<void> } = {}) {
  const at = { browser: undefined as string | undefined, server: [] as string[], made: 0 };
  const key = new Uint8Array([4, 1, 2, 3]);
  const one = (endpoint: string) => ({
    endpoint,
    options: { applicationServerKey: key.buffer },
    toJSON: () => ({ endpoint, keys: { p256dh: "p", auth: "a" } }),
    unsubscribe: async () => {
      at.browser = undefined;
    },
  });
  const pushManager = {
    getSubscription: async () => (at.browser ? one(at.browser) : null),
    subscribe: async () => {
      at.browser = `new-${++at.made}`;
      return one(at.browser);
    },
  };
  const worker = { pushManager, getNotifications: async () => [] };
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: { getRegistration: async () => worker, ready: Promise.resolve(worker) },
  });
  vi.stubGlobal("Notification", { permission: "granted" });
  const client = {
    push: {
      key: async () => {
        await slow;
        return { publicKey: "BAECAw" };
      },
      list: async () => ({ items: at.server.map((endpoint) => ({ id: endpoint, endpoint })) }),
      subscribe: async ({ endpoint }: { endpoint: string }) => void at.server.push(endpoint),
      unsubscribe: async (id: string) => {
        at.server = at.server.filter((kept) => kept !== id);
      },
    },
  } as unknown as OllieClient;
  return { at, client };
}

it("registers again a phone that the server or the browser lost, and leaves one that is known alone", async () => {
  const { at, client } = phone();
  localStorage.setItem(PUSH_KEY, "me");
  at.browser = "old";
  await keepPush(client, "me");
  expect(at).toMatchObject({ browser: "new-1", server: ["new-1"] });
  await keepPush(client, "me");
  expect(at.made).toBe(1);
  at.browser = undefined;
  await keepPush(client, "me");
  expect(at.browser).toBe("new-2");
});

it("leaves nothing behind when alerts are dropped while the phone is being registered", async () => {
  let go = () => {};
  const { at, client } = phone({ slow: new Promise((resolve) => (go = resolve)) });
  localStorage.setItem(PUSH_KEY, "me");
  at.browser = "old";
  const keeping = keepPush(client, "me");
  await new Promise((resolve) => setTimeout(resolve, 5));
  localStorage.removeItem(PUSH_KEY);
  await dropPush(client);
  go();
  await keeping;
  expect(at).toMatchObject({ browser: undefined, server: [] });
});

it("stops the alerts of the person before", async () => {
  const { at, client } = phone();
  localStorage.setItem(PUSH_KEY, "other");
  at.browser = "old";
  await keepPush(client, "me");
  expect(at.browser).toBeUndefined();
  expect(localStorage.getItem(PUSH_KEY)).toBeNull();
});

it("clears what a sign-out left behind, but not the alerts of a sign-in that ended by itself", async () => {
  const { at } = phone();
  localStorage.setItem(PUSH_KEY, "me");
  at.browser = "old";
  await dropLeft();
  expect(at.browser).toBe("old");
  localStorage.removeItem(PUSH_KEY);
  await dropLeft();
  expect(at.browser).toBeUndefined();
});

it("never goes back to an older alert as the last one dealt with", () => {
  setNoted("me", 9);
  setNoted("me", 5);
  expect(noted("me")).toBe(9);
  expect(noted("other")).toBeUndefined();
});

it("says what to change where the browser refuses push, which Brave does as it comes", async () => {
  const { client } = phone();
  const { pushManager } = (await navigator.serviceWorker.ready) as unknown as {
    pushManager: { subscribe: () => Promise<unknown> };
  };
  const works = pushManager.subscribe;
  const fails = (e: Error) => {
    pushManager.subscribe = async () => {
      throw e;
    };
  };
  vi.stubGlobal("Notification", { permission: "granted", requestPermission: async () => "granted" });
  localStorage.clear();
  fails(new DOMException("Registration failed - push service error", "AbortError"));
  await expect(turnOn(client, "me", "BAECAw")).rejects.toThrow("This browser can't reach its push service.");
  // Not wanted yet, so no page says that they stopped.
  expect(localStorage.getItem(PUSH_KEY)).toBeNull();
  Object.defineProperty(navigator, "brave", { configurable: true, value: {} });
  try {
    await expect(turnOn(client, "me", "BAECAw")).rejects.toThrow("Use Google services for push messaging");
    expect(browserName()).toBe("Brave");
    expect(browserName("Mozilla/5.0 (Linux; Android 14) Chrome/161.0 Mobile")).toBe("Chrome");
    // Brave may not answer at all. A server that doesn't is another matter.
    vi.useFakeTimers();
    const told = async () => {
      const saying = turnOn(client, "me", "BAECAw").catch((e: Error) => e.message);
      await vi.advanceTimersByTimeAsync(20_000);
      return saying;
    };
    pushManager.subscribe = () => new Promise(() => {});
    expect(await told()).toContain("Use Google services for push messaging");
    pushManager.subscribe = works;
    client.push.subscribe = () => new Promise(() => {});
    expect(await told()).toBe("Turning on alerts took too long. Try again.");
    vi.useRealTimers();
    fails(new Error("Something else"));
    await expect(turnOn(client, "me", "BAECAw")).rejects.toThrow("Something else");
  } finally {
    vi.useRealTimers();
    delete (navigator as { brave?: unknown }).brave;
  }
});
