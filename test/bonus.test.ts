import { createClient } from "@olliefms/sdk";
import { expect, it } from "vitest";
import {
  anyOf,
  type Bonuses,
  goalOf,
  inShort,
  markOf,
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
const brief = (score: Parameters<typeof targetsOf>[0]) =>
  targetsOf(score).map(({ hint, short, good, pays }) => [hint, short, good, pays]);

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
