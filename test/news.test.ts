import { OllieApiError, type OllieClient } from "@olliefms/sdk";
import { QueryClient } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import type { Entry } from "../src/outbox.js";
import { sendEntry } from "../src/send.js";
import { type Item, newsOf, sayChanges, unconfirmed } from "../src/trips/news.js";
import { stop, trip } from "./trips.js";

const text = (words: string) => ({ text: words, start: null, end: null, appointmentKind: null });
const time = (start: string | null, more: object = {}) => ({
  text: null,
  start,
  end: null,
  appointmentKind: "appointment",
  ...more,
});
const told = (what: string, was: object | null, now: object | null, stopName: string | null = "Halden") => ({
  what,
  stopId: stopName && "b",
  stopName,
  was,
  now,
});
const item = (changes: object[], more: object = {}): Item =>
  ({ tripId: "t", tripNumber: "4471", version: 3, what: "changed", since: "", changes, ...more }) as never;
const ours = trip([stop("a", { timezone: "America/Denver" }), stop("b")]);
const read = (...changes: object[]) => newsOf(item(changes), ours).changes;

it("shows times on the stop's own clock, also for a stop that is gone", () => {
  const [moved] = read(
    told("appointment", time("2099-12-23T14:00:00-06:00"), time("2099-12-23T16:00:00-06:00")),
  );
  expect(moved).toMatchObject({
    what: "Moved",
    title: "Delivery, Halden",
    was: expect.stringContaining("2:00 pm CST"),
    now: expect.stringContaining("4:00 pm CST"),
  });
  const gone = { ...told("stop_removed", time("2099-12-23T14:00:00-07:00"), null), stopId: "gone" };
  expect(read(gone)[0]?.was).toContain("2:00 pm MST");
  const west = { ...told("stop_removed", time("2099-12-23T14:00:00-08:00"), null), stopId: "gone" };
  expect(read(west)[0]?.was).toContain("2:00 pm PST");
});

it("goes by the zone and the kind of stop that the server names", () => {
  const phoenix = time("2099-12-23T14:00:00-07:00", { timezone: "America/Phoenix", text: "Yard, Mesa, AZ" });
  const gone = { ...told("stop_removed", phoenix, null, "Yard"), stopId: "gone", stopType: "delivery" };
  expect(read(gone)[0]).toMatchObject({
    title: "Delivery, Yard",
    was: expect.stringContaining("2:00 pm MST"),
  });
  // In summer the same clock is California's.
  const summer = { ...phoenix, start: "2099-07-23T14:00:00-07:00" };
  expect(read({ ...gone, was: summer })[0]?.was).toContain("2:00 pm MST");
  expect(read({ ...gone, was: { ...summer, timezone: null }, stopType: null })[0]).toMatchObject({
    title: "Yard",
    was: expect.stringContaining("2:00 pm PDT"),
  });
});

it("shows the old time on the old clock when the stop moves to another zone", () => {
  const [moved] = read(
    told("appointment", time("2099-12-23T14:00:00-08:00"), time("2099-12-23T14:00:00-06:00")),
  );
  expect(moved).toMatchObject({
    what: "Moved",
    was: expect.stringContaining("2:00 pm PST"),
    now: expect.stringContaining("2:00 pm CST"),
  });
});

it("names each change in a driver's words", () => {
  const list = read(
    told("truck", text("12"), text("14"), null),
    told("trailers", text("53A"), null, null),
    told("stop_added", null, { ...time("2099-12-23T14:00:00-06:00"), text: "Halden, Memphis, TN" }),
    told("service_type", text("live_load"), text("drop_and_hook")),
    told("hazmat", text("no"), text("yes")),
    told("instructions", text("Dock 4"), null),
    told("appointment", time("2099-12-23T14:00:00-06:00"), {
      ...time("2099-12-23T14:00:00-06:00"),
      appointmentKind: "fcfs",
    }),
    told("something_new", null, text("X")),
  );
  expect(list.map(({ id: _, ...rest }) => rest)).toEqual([
    { what: "New truck", was: "12", now: "14" },
    { what: "New trailer", was: "53A", now: "None" },
    { what: "Added", title: "Delivery, Halden", now: expect.stringMatching(/^Memphis, TN, .*2:00 pm CST$/) },
    { what: "Service", title: "Delivery, Halden", was: "Live load", now: "Drop and hook" },
    { what: "Hazmat", title: "Delivery, Halden", was: "No", now: "Yes" },
    { what: "Notes", title: "Delivery, Halden", now: "Removed" },
    {
      what: "Appointment",
      title: "Delivery, Halden",
      was: expect.stringMatching(/^Appointment, .*2:00 pm CST$/),
      now: expect.stringMatching(/^First come, .*2:00 pm CST$/),
    },
    { what: "Changed", title: "Delivery, Halden", now: "X" },
  ]);
  expect(sayChanges(list)).toBe("8 changes");
  expect(sayChanges(list.slice(0, 1))).toBe("New truck");
});

it("says how a trip ended, also one that can't be opened any more", () => {
  expect(newsOf(item([], { what: "reassigned" }), undefined)).toMatchObject({
    number: "4471",
    over: "no longer yours",
    changes: [],
  });
});

const entry: Entry = {
  id: "e",
  key: "k",
  owner: "dale",
  at: 0,
  trip: "t",
  tripNumber: "4471",
  stop: "",
  stopName: "",
  timezone: "",
  what: { kind: "got", version: 3 },
};

it("confirms what was shown, and keeps what was changed meanwhile", async () => {
  const newer = item([], { version: 4 });
  const other = item([], { tripId: "u" });
  const confirmTrip = vi.fn(async () => ({ items: [newer] }));
  const queries = new QueryClient();
  queries.setQueryData(["trips", "changes"], [item([]), other]);
  const client = { me: { confirmTrip } } as unknown as OllieClient;
  expect(await sendEntry(client, queries, entry)).toBe("done");
  expect(confirmTrip).toHaveBeenCalledWith("t", { version: 3 });
  expect(queries.getQueryData(["trips", "changes"])).toEqual([other, newer]);
});

it("lets go of a trip that has nothing to confirm", async () => {
  const gone = new OllieApiError("me.confirmTrip", 404, {});
  const client = { me: { confirmTrip: () => Promise.reject(gone) } } as unknown as OllieClient;
  const queries = new QueryClient();
  queries.setQueryData(["trips", "changes"], [item([])]);
  expect(await sendEntry(client, queries, entry)).toBe("done");
  expect(queries.getQueryData(["trips", "changes"])).toEqual([]);
});

it("asks again only for what is newer than a waiting confirmation, or one that was refused", () => {
  const [same, newer, other] = [item([]), item([], { version: 4 }), item([], { tripId: "u" })];
  expect(unconfirmed([same, other], [entry])).toEqual([other]);
  expect(unconfirmed([newer], [entry])).toEqual([newer]);
  expect(unconfirmed([same], [{ ...entry, problem: "No" }])).toEqual([same]);
});
