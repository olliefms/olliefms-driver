import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";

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
