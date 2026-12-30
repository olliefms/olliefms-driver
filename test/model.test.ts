import { expect, it } from "vitest";
import type { Entry } from "../src/outbox.js";
import { against, appointment, inOrder, lateBy, mayRecord, withEntries } from "../src/trips/model.js";
import { stop, trip } from "./trips.js";

const T = (hour: number) => new Date(Date.UTC(2026, 11, 23, hour)).toISOString();
const entry = (id: string, field: "actualArrival" | "actualDeparture", to: string | null, more = {}): Entry =>
  ({ trip: "t", stop: id, what: { kind: "time", field, to, was: null }, ...more }) as Entry;

it("shows a trip as it will be once what waits is sent", () => {
  const was = trip([stop("a"), stop("b")]);
  const left = withEntries(was, [entry("a", "actualArrival", T(1)), entry("a", "actualDeparture", T(2))]);
  expect(left.status).toBe("in_transit");
  expect(left.stops?.[0]).toMatchObject({ actualArrival: T(1), actualDeparture: T(2) });
  const done = withEntries(left, [entry("b", "actualArrival", T(3)), entry("b", "actualDeparture", T(4))]);
  expect(done.status).toBe("delivered");
  expect(withEntries(done, [entry("b", "actualDeparture", null)]).status).toBe("in_transit");
  expect(was.status).toBe("dispatched");
});

it("leaves out what was refused, and other trips' entries", () => {
  const was = trip([stop("a")]);
  expect(withEntries(was, [entry("a", "actualArrival", T(1), { problem: "No." })])).toBe(was);
  expect(withEntries(was, [entry("a", "actualArrival", T(1), { trip: "other" })])).toBe(was);
});

it("lets a time be set in order, and changed until a later stop is reached", () => {
  const [a, b, c] = [stop("a", { actualArrival: T(1), actualDeparture: T(2) }), stop("b"), stop("c")];
  const run = trip([a, b, c], { status: "in_transit" });
  expect([a, b, c].map((one) => mayRecord(run, one))).toEqual([true, true, false]);
  const at = { ...b, actualArrival: T(3) };
  expect([a, at, c].map((one) => mayRecord(trip([a, at, c], { status: "in_transit" }), one))).toEqual([
    false,
    true,
    false,
  ]);
  expect(mayRecord(trip([stop("a")], { status: "assigned" }), stop("a"))).toBe(false);
});

it("judges a time against the whole window", () => {
  const window = stop("a", { appointmentStart: T(14), appointmentEnd: T(16) });
  expect(against(window, T(13), null)).toEqual({ says: "1h early", tone: "good" });
  expect(against(window, T(15), null)).toEqual({ says: "On time", tone: "good" });
  expect(against(window, T(17), 60)).toEqual({ says: "1h late", tone: "watch" });
  expect(against(stop("a"), T(1), null)).toBeUndefined();
});

it("says late only where the server does", () => {
  const window = stop("a", { appointmentStart: T(14), appointmentEnd: T(16) });
  const past = { says: "1h after", tone: "plain" };
  expect(against(window, T(17), 0)).toEqual(past);
  expect(against(window, T(17), null)).toEqual(past);
  expect(lateBy(stop("a", { runningLateMinutes: 9 }))).toBe(9);
  expect(lateBy(stop("a", { actualArrival: T(17), lateMinutes: 0, runningLateMinutes: 9 }))).toBe(0);
  // What the server said of another time doesn't hold for one that waits to be sent.
  const was = trip([stop("a", { eta: T(20), runningLateMinutes: 240 })]);
  const delay = { trip: "t", stop: "a", what: { kind: "delay", eta: T(17) } } as unknown as Entry;
  expect(withEntries(was, [delay]).stops?.map(lateBy)).toEqual([null]);
  const there = trip([stop("a", { actualArrival: T(20), lateMinutes: 240 })]);
  expect(withEntries(there, [entry("a", "actualArrival", T(17))]).stops?.map(lateBy)).toEqual([null]);
});

it("writes a window on the stop's own clock", () => {
  const window = stop("a", { appointmentStart: T(14), appointmentEnd: T(16) });
  expect(appointment(window, Date.parse(T(12)))).toBe("8:00 am CST to 10:00 am CST");
});

it("puts the trip begun first, then the one dispatched, then by time", () => {
  const begun = trip([stop("a", { actualArrival: T(9) })], { id: "begun", status: "dispatched" });
  const early = trip([stop("a", { appointmentStart: T(8) })], { id: "early", status: "dispatched" });
  const planned = trip([stop("a", { appointmentStart: T(1) })], { id: "planned", status: "assigned" });
  const { current, next } = inOrder([planned, early, begun]);
  expect(current?.id).toBe("begun");
  expect(next.map(({ id }) => id)).toEqual(["planned", "early"]);
  expect(inOrder([planned]).current).toBeUndefined();
});
