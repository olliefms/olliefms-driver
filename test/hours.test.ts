import type { OllieClient } from "@olliefms/sdk";
import { QueryClient } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import {
  aheadOf,
  hoursOf,
  isFresh,
  type Left,
  minutesOf,
  type NewHours,
  type Plan,
} from "../src/hours/model.js";
import type { Entry } from "../src/outbox.js";
import { sendEntry } from "../src/send.js";
import { MINUTE } from "../src/time.js";

const NOW = Date.parse("2026-12-23T12:00:00Z");
const typed: NewHours = {
  status: "driving",
  asOf: "2026-12-23T11:55:00.000Z",
  driveMinutes: 300,
  windowMinutes: 400,
  cycleMinutes: 2_000,
};
const entry = (more: Partial<Entry> = {}): Entry => ({
  id: "e",
  key: "k",
  owner: "dale",
  at: NOW,
  trip: "",
  tripNumber: "",
  stop: "",
  stopName: "",
  timezone: "",
  what: { kind: "hours", hours: typed },
  ...more,
});
const left = {
  driver: { id: "d", name: "Dale" },
  entered: { status: "off_duty", asOf: "2026-12-23T08:00:00Z", restingSince: "2026-12-23T07:00:00Z" },
  now: { driveMinutes: 660, windowMinutes: 840, cycleMinutes: 3_000 },
  unusable: null,
} as unknown as Left;

it("shows the server's hours until newer ones wait to be sent", () => {
  expect(hoursOf(left, NOW, [])).toMatchObject({ drive: 660, status: "off_duty", at: NOW });
  expect(hoursOf(left, NOW, [entry()])).toMatchObject({ drive: 300, shift: 400, at: NOW - 5 * MINUTE });
  // Refused ones never count.
  expect(hoursOf(left, NOW, [entry({ problem: "No" } as Partial<Entry>)])).toMatchObject({ drive: 660 });
  expect(hoursOf({ ...left, now: null } as Left, NOW, [])).toBeUndefined();
});

it("says when figures are too old to go by", () => {
  const hours = hoursOf(left, NOW, []);
  if (!hours) throw new Error("no hours");
  expect(isFresh(hours, NOW + 14 * MINUTE)).toBe(true);
  expect(isFresh(hours, NOW + 15 * MINUTE)).toBe(false);
});

it("reads hours and minutes, and refuses what no log shows", () => {
  expect(minutesOf("6", "45", 660)).toBe(405);
  expect(minutesOf("11", "", 660)).toBe(660);
  expect(minutesOf("11", "1", 660)).toBeUndefined();
  expect(minutesOf("", "30", 660)).toBeUndefined();
  expect(minutesOf("5", "60", 660)).toBeUndefined();
});

it("puts a plan's rests and stops in the order they come, and leaves the driving out", () => {
  const hour = (n: number) => `2026-12-23T${n}:00:00Z`;
  const events = (["drive", "break", "service", "rest"] as const).map((type, i) => ({
    type,
    from: hour(10 + i * 2),
    to: hour(11 + i * 2),
  }));
  const stops = [{ name: "Halden", arriveAt: hour(14), lateMinutes: 5, tripStopId: "s" }];
  const ahead = aheadOf({ events, stops } as unknown as Plan, [{ id: "s", timezone: "America/Chicago" }]);
  expect(ahead.map(({ name }) => name)).toEqual(["30 min break", "Halden", "10 h rest"]);
  expect(ahead[1]).toMatchObject({ late: 5, timezone: "America/Chicago" });
});

it("sends hours as they were when typed, once", async () => {
  const create = vi.fn(async () => ({}));
  const client = { hos: { hours: { create } } } as unknown as OllieClient;
  await expect(sendEntry(client, new QueryClient(), entry())).resolves.toBe("done");
  expect(create).toHaveBeenCalledWith(typed, { idempotencyKey: "k" });
});
