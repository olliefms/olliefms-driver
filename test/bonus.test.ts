import { createClient } from "@olliefms/sdk";
import { expect, it } from "vitest";
import {
  anyOf,
  type Bonuses,
  goalOf,
  inShort,
  markOf,
  marks,
  nameOf,
  periodOf,
  rateOf,
  readBonuses,
  readingOf,
  targetsOf,
} from "../src/pay/bonus.js";

const none: Bonuses = { current: [], waiting: [], decided: [] };
const answering = (body: object, status = 200) => {
  const asked: string[] = [];
  const client = createClient({
    baseUrl: "https://fleet.example.com",
    auth: "token",
    fetch: async (input, init) => {
      asked.push(new Request(input, init).url);
      return Response.json(body, { status });
    },
  });
  return { client, asked };
};

it("reads the driver's own, and none from a server without bonuses", async () => {
  const { client, asked } = answering(none);
  expect(await readBonuses(client, "d1")).toEqual(none);
  expect(asked).toEqual(["https://fleet.example.com/v1/drivers/d1/bonuses"]);
  expect(await readBonuses(answering({ status: 404, title: "No" }, 404).client, "d1")).toEqual(none);
  await expect(readBonuses(answering({ status: 403, title: "No" }, 403).client, "d1")).rejects.toThrow();
});

it("says in one line what is going on and what waits for the office", () => {
  const one = (period: string, soFar: number) => ({ program: { period }, result: { soFar } });
  const said = (current: object[], waiting: object[] = []) =>
    inShort({ ...none, current, waiting } as unknown as Bonuses);
  // What only has a day to come isn't earned yet.
  expect(said([one("quarter", 74.4), one("month", 18.7), one("event", 150)])).toBe("$93.10 so far");
  expect(said([one("event", 150)])).toBe("");
  expect(said([one("quarter", 0)])).toBe("$0.00 so far");
  expect(said([one("quarter", 0)], [one("quarter", 500)])).toBe("$500.00 in review");
  expect(said([one("quarter", 93)], [one("quarter", 500)])).toBe("$93.00 so far, $500.00 in review");
  expect(anyOf(none)).toBe(false);
  expect(anyOf({ ...none, current: [one("event", 150)] } as unknown as Bonuses)).toBe(true);
});

const part = (amount: number) => ({ basis: "amount" as const, rate: amount, quantity: 1, amount });
const step = (goal: number, rate: number) => ({ goal, basis: "amount" as const, rate });
const quarter = { from: "2026-10-01", to: "2026-12-31" };
const week = { from: "2026-12-20", to: "2026-12-26" };
const brief = (score: Omit<Parameters<typeof targetsOf>[0], "measured">) =>
  targetsOf({ ...score, measured: [] }, quarter).map(({ hint, short, good, pays }) => [
    hint,
    short,
    good,
    pays,
  ]);

it("shows what an extra still offers, and what it paid at the best step", () => {
  const extra = { measure: "on_time_percent", goal: null, part: null, next: step(75, 100) };
  expect(brief({ musts: [], extras: [extra] })).toEqual([["Goal 75%: $100.00", undefined, false, undefined]]);
  const most = { ...extra, goal: 95, part: part(200), next: null };
  expect(brief({ musts: [], extras: [most] })).toEqual([["Goal 95%", undefined, true, 200]]);
});

it("offers no better step of a count that never goes down", () => {
  const extra = { measure: "speeding_events", goal: 1, part: part(50), next: step(0, 100) };
  expect(brief({ musts: [], extras: [extra] })).toEqual([["Max 1", undefined, true, 50]]);
  const over = { ...extra, goal: null, part: null, next: step(1, 50) };
  expect(brief({ musts: [], extras: [over] })).toEqual([["Max 1", "Missed", false, undefined]]);
  // Idling can still come down.
  const idle = { measure: "idle_percent", goal: null, part: null, next: step(25, 50) };
  expect(brief({ musts: [], extras: [idle] })).toEqual([["Max 25%: $50.00", undefined, false, undefined]]);
});

it("promises nothing after a must was missed for good, and says so", () => {
  const extras = [{ measure: "on_time_percent", goal: 75, part: null, next: step(95, 100) }];
  expect(brief({ musts: [{ measure: "violations", goal: 0, met: false }], extras })).toEqual([
    ["Max 0, or no bonus", "Missed", false, undefined],
    ["Goal 95%", undefined, false, undefined],
  ]);
  expect(brief({ musts: [{ measure: "miles", goal: 5000, met: false }], extras })).toEqual([
    ["Goal 5,000, or no bonus", "Not yet", false, undefined],
    ["Goal 95%: $100.00", undefined, false, undefined],
  ]);
});

it("names periods", () => {
  expect(periodOf({ from: "2026-10-01", to: "2026-12-31" })).toBe("Q4 2026");
  expect(periodOf({ from: "2027-01-01", to: "2027-03-31" })).toBe("Q1 2027");
  expect(periodOf({ from: "2026-02-01", to: "2026-02-28" })).toBe("February 2026");
  expect(periodOf({ from: "2026-01-01", to: "2026-12-31" })).toBe("2026");
  expect(periodOf({ from: "2020-12-19", to: "2020-12-19" })).toBe("Dec 19, 2020");
});

it("puts goals, readings and rates into words", () => {
  expect(goalOf("on_time_percent", 95)).toBe("Goal 95%");
  expect(goalOf("violations", 0)).toBe("Max 0");
  expect(goalOf("fuel_mpg", 7.2)).toBe("Goal 7.2 mpg");
  const measured = (measure: string, value: number | null, good = null as number | null, of = good) => [
    { measure, value, good, of, against: [], excused: [] },
  ];
  expect(readingOf("on_time_percent", measured("on_time_percent", 93.33, 14, 15))).toBe("93.33% (14 of 15)");
  expect(readingOf("miles", measured("miles", 12400))).toBe("12,400");
  expect(readingOf("violations", measured("violations", 0))).toBe("0");
  expect(readingOf("idle_percent", measured("idle_percent", null))).toBe("None yet");
  expect(readingOf("miles", [])).toBe("None yet");
  expect(rateOf({ basis: "per_mile", rate: 0.015 })).toBe("$0.015 a mile");
  expect(rateOf({ basis: "percent", rate: 2.125 })).toBe("2.125% of trip pay");
  expect(rateOf({ basis: "amount", rate: 250 })).toBe("$250.00");
  // One that a newer server measures.
  expect(nameOf("seat_belt_percent")).toBe("Seat belt percent");
});

it("names pay periods by their days, whole months or not", () => {
  const now = new Date("2026-12-29T12:00:00Z");
  const named = (from: string, to: string) => periodOf({ from, to }, now);
  expect(named("2026-12-20", "2026-12-26")).toBe("Dec 20 to 26");
  expect(named("2026-12-27", "2027-01-02")).toBe("Dec 27 to Jan 2, 2027");
  expect(named("2025-12-14", "2025-12-20")).toBe("Dec 14 to 20, 2025");
  expect(named("2026-11-29", "2026-12-12")).toBe("Nov 29 to Dec 12");
  expect(named("2026-12-01", "2026-12-15")).toBe("Dec 1 to 15");
  expect(named("2026-12-16", "2026-12-31")).toBe("Dec 16 to 31");
  expect(named("2026-12-01", "2026-12-31")).toBe("December 2026");
  // Four weeks that end with a month.
  expect(named("2026-10-04", "2026-10-31")).toBe("Oct 4 to 31");
});

it("says when a driver is clear again, each target by its own days", () => {
  const item = {
    day: "2026-11-03",
    tripNumber: null,
    place: null,
    late: null,
    excused: null,
    recordId: "r1",
  };
  const measured = [
    { measure: "violations", days: 90, value: 1, good: null, of: null, against: [item], excused: [] },
    { measure: "violations", days: 365, value: 2, good: null, of: null, against: [item], excused: [] },
  ];
  const musts = [
    { measure: "violations", goal: 0, days: 90, met: false, clearOn: "2027-02-01" },
    { measure: "violations", goal: 2, days: 365, met: true, clearOn: null },
  ];
  expect(targetsOf({ musts, extras: [], measured }, week)).toEqual([
    {
      measure: "violations",
      hint: "Max 0 in 90 days, or no bonus",
      reading: "1",
      short: "Missed",
      good: false,
      since: ["2026-11-03"],
      clearOn: "2027-02-01",
    },
    { measure: "violations", hint: "Max 2 in 365 days, or no bonus", reading: "2", good: true },
  ]);
  // One record once, however many targets count it, and every other record too.
  const other = [{ ...measured[0], against: [item, { ...item, recordId: "r2" }] }, measured[1]];
  const listed = marks({ measured: other } as unknown as Parameters<typeof marks>[0]);
  expect(listed.map(({ recordId }) => recordId)).toEqual(["r1", "r2"]);
  // Two of one day are one date beside the target.
  const both = other as typeof measured;
  expect(targetsOf({ musts, extras: [], measured: both }, week)[0]?.since).toEqual(["2026-11-03"]);
});

it("names the days a target looks back only where they are more than the period", () => {
  const must = (measure: string, days: number, met = true) => ({
    measure,
    goal: 0,
    days,
    met,
    clearOn: null,
  });
  const hint = (days: number, span: typeof week) =>
    targetsOf({ musts: [must("violations", days)], extras: [], measured: [] }, span)[0]?.hint;
  // The server counts the whole quarter for both.
  expect(hint(30, quarter)).toBe("Max 0, or no bonus");
  expect(hint(90, quarter)).toBe("Max 0, or no bonus");
  expect(hint(93, quarter)).toBe("Max 0 in 93 days, or no bonus");
  expect(hint(14, week)).toBe("Max 0 in 14 days, or no bonus");
  // Three days that count of a week: the server looks back five.
  expect(hint(5, { from: "2026-12-24", to: "2026-12-26" })).toBe("Max 0 in 5 days, or no bonus");
  const clean = { ...must("clean_inspections", 365, false), goal: 1 };
  const [target] = targetsOf({ musts: [clean], extras: [], measured: [] }, week);
  expect(target).toMatchObject({ hint: "Goal 1 in 365 days, or no bonus", short: "Not yet" });
  expect(target?.clearOn).toBeUndefined();
});

it("gives a set amount for the part of a pay period that counts, and never cuts a rate", () => {
  const cut = { days: 3, of: 7 };
  expect(rateOf({ basis: "amount", rate: 70 }, cut)).toBe("$30.00");
  // Rounded as the server does it.
  expect(rateOf({ basis: "amount", rate: 1.15 }, { days: 7, of: 14 })).toBe("$0.58");
  expect(rateOf({ basis: "per_mile", rate: 0.05 }, cut)).toBe("$0.05 a mile");
  const extras = [{ measure: "on_time_percent", goal: null, part: null, next: step(95, 70) }];
  expect(
    targetsOf({ musts: [], extras, measured: [], cut }, { from: "2026-12-24", to: "2026-12-26" })[0]?.hint,
  ).toBe("Goal 95%: $30.00");
});

it("says what counted against the driver", () => {
  const item = { day: "2026-12-20", tripNumber: "T-9", place: "Halden", late: 48, excused: null };
  expect(markOf({ measure: "on_time_percent", ...item })).toEqual({
    how: "48 min late",
    where: "T-9, Halden",
  });
  expect(markOf({ measure: "on_time_percent", ...item, late: 1500 }).how).toBe("25h late");
  expect(markOf({ measure: "paperwork_percent", ...item, late: null }).how).toBe("No POD");
  expect(markOf({ measure: "paperwork_percent", ...item, late: 30.5 }).how).toBe("POD after 30h 30m");
  expect(markOf({ measure: "paperwork_percent", ...item, late: 120 }).how).toBe("POD after 5 days");
  expect(markOf({ measure: "violations", ...item, tripNumber: null, place: null })).toEqual({
    how: "Violations",
    where: "",
  });
});
