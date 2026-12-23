import { expect, it } from "vitest";
import { mayTell } from "../src/trips/tips.js";
import { stop, trip } from "./trips.js";

const NOW = Date.parse("2026-12-23T12:00:00Z");
const DAYS = (n: number) => new Date(NOW - n * 86_400_000).toISOString();
const sent = { dispatchedAt: DAYS(50), dispatchedBy: "u" };

it("offers tips to a driver who was sent there, for a month", () => {
  const may = (one: Parameters<typeof stop>[1], more: Partial<ReturnType<typeof trip>>) =>
    mayTell({ ...trip([]), ...more }, stop("a", one), NOW);
  expect(may({}, { dispatch: sent })).toBe(true);
  expect(may({}, { dispatch: null })).toBe(false);
  expect(may({ actualArrival: DAYS(29) }, { dispatch: sent })).toBe(true);
  expect(may({ actualArrival: DAYS(31) }, { dispatch: sent })).toBe(false);
  expect(may({ skipped: true }, { dispatch: sent })).toBe(false);
  expect(may({}, { dispatch: sent, completion: { completedAt: DAYS(31), completedBy: "u" } })).toBe(false);
});
