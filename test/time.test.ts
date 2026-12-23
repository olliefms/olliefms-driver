import { expect, it } from "vitest";
import { boxValue, lastMomentOf, momentOf, when } from "../src/time.js";

const zone = "America/Chicago";
const now = Date.parse("2026-12-23T18:00:00Z");

it.each([
  ["2026-12-23T20:00:00Z", "2:00 pm CST"],
  ["2026-12-24T14:00:00Z", "Thu 8:00 am CST"],
  ["2026-12-22T14:00:00Z", "Tue 8:00 am CST"],
  ["2026-12-30T14:00:00Z", "Wed, Dec 30, 8:00 am CST"],
  ["2027-01-05T14:00:00Z", "Tue, Jan 5 2027, 8:00 am CST"],
])("writes %s as %s", (iso, words) => {
  expect(when(iso, zone, now)).toBe(words);
});

it("reads a box back on the stop's clock, across a clock change", () => {
  for (const iso of ["2026-12-23T20:00:00Z", "2026-03-08T09:30:00Z", "2026-11-01T08:30:00Z"]) {
    const [day = "", time = ""] = boxValue(Date.parse(iso), zone).split("T");
    expect(momentOf(day, time, zone)).toBe(Date.parse(iso));
  }
});

it("takes the later of the two when the clocks go back, unless that is still to come", () => {
  const read = (now: string) =>
    new Date(lastMomentOf("2026-11-01", "01:30", "America/Chicago", Date.parse(now))).toISOString();
  expect(read("2026-11-01T17:30:00Z")).toBe("2026-11-01T07:30:00.000Z");
  expect(read("2026-11-01T06:45:00Z")).toBe("2026-11-01T06:30:00.000Z");
  const usual = lastMomentOf("2026-12-22", "20:00", "America/Chicago", Date.parse("2026-12-23T17:30:00Z"));
  expect(new Date(usual).toISOString()).toBe("2026-12-23T02:00:00.000Z");
});
