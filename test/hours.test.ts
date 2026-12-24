import type { OllieClient } from "@olliefms/sdk";
import { QueryClient } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import {
  aheadOf,
  questionOf as ask,
  type Estimate,
  estimateOf,
  hoursOf,
  isFresh,
  type Left,
  minutesOf,
  type NewHours,
  type Plan,
} from "../src/hours/model.js";
import { createOutbox, type Entry, type What } from "../src/outbox.js";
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
  // Somebody entered newer ones elsewhere meanwhile.
  const early = { kind: "hours" as const, hours: { ...typed, asOf: "2026-12-23T07:59:00Z" } };
  expect(hoursOf(left, NOW, [entry({ what: early })])).toMatchObject({ drive: 660 });
  // Refused ones never count.
  expect(hoursOf(left, NOW, [entry({ problem: "No" } as Partial<Entry>)])).toMatchObject({ drive: 660 });
  expect(hoursOf({ ...left, now: null } as Left, NOW, [])).toBeUndefined();
});

const parked = (more: object = {}): Estimate => ({
  seenAt: "2026-12-23T11:50:00Z",
  rests: [],
  parked: {
    from: "2026-12-23T00:00:00Z",
    to: "2026-12-23T11:00:00Z",
    counted: "unconfirmed",
    ifOffDuty: { ...typed, asOf: "2026-12-23T11:00:00.000Z", status: "off_duty" },
    ifOnDuty: { ...typed, asOf: "2026-12-23T11:00:00.000Z", status: "on_duty" },
    ...more,
  },
});

const questionOf = (estimate: Estimate | undefined) => ask(estimate, READ, NOW);
const READ = Date.parse("2026-12-23T11:55:00Z");
it("asks about 10 hours or more, and whether a truck still stands only while that is known", () => {
  expect(questionOf(parked())).toMatchObject({
    still: false,
    times: [{ from: "2026-12-23T00:00:00Z", to: "2026-12-23T11:00:00Z" }],
    offDuty: { status: "off_duty" },
    onDuty: { status: "on_duty" },
  });
  expect(questionOf(parked({ counted: "short", to: null }))).toBeUndefined();
  expect(questionOf(parked({ to: null }))).toMatchObject({ still: true });
  // Read before the signal went: the truck may have left.
  expect(ask(parked({ to: null }), READ, READ + 16 * MINUTE)).toBeUndefined();
  expect(ask(parked(), READ, READ + 16 * MINUTE)).toBeDefined();
  expect(questionOf({ ...parked(), parked: null })).toBeUndefined();
  // An older server says nothing of it.
  expect(questionOf(estimateOf(left))).toBeUndefined();
});

it("never shows what an answer about the past leaves as what is left now", async () => {
  const what: What = { kind: "hours", answer: true, hours: { ...typed, driveMinutes: 660 } };
  expect(hoursOf(left, NOW, [entry({ what })])).toBeUndefined();
  const queries = new QueryClient();
  queries.setQueryData(["hours", "left"], left);
  const create = async () => ({ ...what.hours, driverId: "d" });
  const client = { hos: { hours: { create } } } as unknown as OllieClient;
  expect(await sendEntry(client, queries, entry({ what }), async () => undefined)).toBe("done");
  const now = queries.getQueryData<Left>(["hours", "left"]);
  expect(now?.now).toBeNull();
  expect(hoursOf(now, NOW, [])).toBeUndefined();
});

it("names every rest that the answer settles, each once", () => {
  const first = { from: "2026-12-21T00:00:00Z", to: "2026-12-21T11:00:00Z" };
  const last = { from: "2026-12-23T00:00:00Z", to: "2026-12-23T11:00:00Z" };
  const asked = questionOf({ ...parked({ counted: "rest" }), rests: [first, last] });
  expect(asked?.times).toEqual([first, last]);
});

it("says when figures are too old to go by", () => {
  const hours = hoursOf(left, NOW, []);
  if (!hours) throw new Error("no hours");
  expect(isFresh(hours, NOW + 14 * MINUTE)).toBe(true);
  expect(isFresh(hours, NOW + 15 * MINUTE)).toBe(false);
  // A phone whose clock was put back.
  expect(isFresh(hours, NOW - 60 * MINUTE)).toBe(false);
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

const saved = { ...typed, id: "h", driverId: "d", breakMinutes: null, restingSince: null };

it("shows what was sent although the server can't be asked again", async () => {
  const create = vi.fn(async () => saved);
  const client = { hos: { hours: { create } } } as unknown as OllieClient;
  const queries = new QueryClient();
  queries.setQueryData(["hours", "left"], left);
  await expect(sendEntry(client, queries, entry())).resolves.toBe("done");
  expect(create).toHaveBeenCalledWith(typed, { idempotencyKey: "k" });
  const at = queries.getQueryState(["hours", "left"])?.dataUpdatedAt ?? 0;
  expect(hoursOf(queries.getQueryData(["hours", "left"]), at, [])).toMatchObject({
    drive: 300,
    status: "driving",
    at: Date.parse(typed.asOf),
  });
});

it("never shows hours sent late over newer ones", async () => {
  const client = { hos: { hours: { create: async () => saved } } } as unknown as OllieClient;
  const queries = new QueryClient();
  const newer = { ...left, entered: { ...left.entered, asOf: "2026-12-23T11:58:00Z" } };
  queries.setQueryData(["hours", "left"], newer);
  await sendEntry(client, queries, entry());
  expect(queries.getQueryData(["hours", "left"])).toEqual(newer);
});

it("doesn't let hours wait for a trailer that can't be sent, nor the other way round", async () => {
  const rows = new Map<string, Entry>();
  const box = createOutbox({
    all: async () => [...rows.values()],
    pages: async () => undefined,
    put: async (one) => !!rows.set(one.id, one),
    remove: async (id) => rows.delete(id),
  });
  const seen: What = { kind: "seen", defect: "d", words: "Flat tire" };
  const stuck = { now: "seen" };
  const sent: string[] = [];
  await box.open("dale", async ({ what }) => {
    if (what.kind === stuck.now) return "later";
    sent.push(what.kind);
    return "done";
  });
  await box.add({ ...entry(), what: seen });
  await box.add(entry());
  await vi.waitFor(() => expect(sent).toEqual(["hours"]));
  stuck.now = "hours";
  await box.add(entry());
  await box.add({ ...entry(), what: seen });
  await vi.waitFor(() => expect(sent).toEqual(["hours", "seen", "seen"]));
});
