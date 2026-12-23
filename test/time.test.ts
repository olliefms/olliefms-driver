import { expect, it } from "vitest";
import { boxValue, momentOf, when } from "../src/time.js";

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
