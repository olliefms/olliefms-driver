import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { arrived, type Notice } from "../src/notices/model.js";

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
