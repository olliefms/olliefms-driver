import { createClient } from "@olliefms/sdk";
import { expect, it } from "vitest";
import {
  anyOf,
  type Bonuses,
  goalOf,
  markOf,
  nameOf,
  periodOf,
  rateOf,
  readBonuses,
  readingOf,
  soFar,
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

it("adds up what is going on, and not what only has a day to come", () => {
  const one = (period: string, soFar: number) => ({ program: { period }, result: { soFar } });
  const all = { ...none, current: [one("quarter", 74.4), one("month", 18.7), one("event", 150)] };
  expect(soFar(all as unknown as Bonuses)).toBe(93.1);
  expect(soFar({ ...none, current: [one("event", 150)] } as unknown as Bonuses)).toBeUndefined();
  expect(anyOf(none)).toBe(false);
  expect(anyOf(all as unknown as Bonuses)).toBe(true);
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
  expect(rateOf({ basis: "percent", rate: 2.5 })).toBe("2.5% of trip pay");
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
  expect(markOf({ measure: "paperwork_percent", ...item, late: null }).how).toBe("No POD");
  expect(markOf({ measure: "paperwork_percent", ...item, late: 30.5 }).how).toBe("POD after 30.5 hours");
  expect(markOf({ measure: "paperwork_percent", ...item, late: 80 }).how).toBe("POD after 3 days");
  expect(markOf({ measure: "violations", ...item, tripNumber: null, place: null })).toEqual({
    how: "Violations",
    where: "",
  });
});
