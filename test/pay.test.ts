import { createClient } from "@olliefms/sdk";
import { expect, it } from "vitest";
import { type AwayDay, awayPdf, byMonth, readAway, tally, uncounted, yearOf } from "../src/pay/away.js";
import { grouped, type Settlement, wagesLeft, wording } from "../src/pay/model.js";

const day = (day: string, more: Partial<AwayDay> = {}): AwayDay => ({
  day,
  counts: "full",
  needsReview: false,
  place: null,
  correction: null,
  ...more,
});

const serving = (answer: () => Response) => {
  const asked: Request[] = [];
  const client = createClient({
    baseUrl: "https://fleet.example.com",
    auth: "token",
    fetch: async (input, init) => {
      asked.push(new Request(input, init));
      return answer();
    },
  });
  return { client, asked };
};

it("asks for a year's days as the driver, newest first", async () => {
  const items = [
    day("2026-11-30", { counts: "leaving" }),
    day("2026-12-01", { counts: null }),
    day("2026-12-02", { counts: null, correction: { reason: "Was home" } }),
    day("2026-12-03", { needsReview: true }),
  ];
  const { client, asked } = serving(() => Response.json({ items }));
  const { days, counted } = await readAway(client, "d1", 2026);
  expect(counted).toBeUndefined();
  expect(asked[0]?.url).toBe(
    "https://fleet.example.com/v1/drivers/d1/days-away?from=2026-01-01&to=2026-12-31",
  );
  expect(asked[0]?.headers.get("authorization")).toBe("Bearer token");
  expect(days.map((one) => one.day)).toEqual(["2026-12-03", "2026-12-02", "2026-11-30"]);
  expect(tally(days)).toEqual({ away: 2, full: 1, partial: 1, review: 1 });
  expect(byMonth(days).map(({ name, days }) => [name, days.length])).toEqual([
    ["December", 2],
    ["November", 1],
  ]);
});

it("has none from a server without them, and passes on any other fault", async () => {
  const answer = (status: number) => serving(() => Response.json({ status, title: "No" }, { status }));
  expect(await readAway(answer(404).client, "d1", 2026)).toEqual({ year: 2026, days: [] });
  await expect(readAway(answer(403).client, "d1", 2026)).rejects.toThrow();
});

it("passes on which dates were counted", async () => {
  const counted = [{ from: "2026-11-03", to: "2026-12-24" }];
  const { client } = serving(() => Response.json({ items: [day("2026-12-03")], counted }));
  expect((await readAway(client, "d1", 2026)).counted).toEqual(counted);
});

it("names the dates that weren't counted, as the server's PDF does", () => {
  const now = Date.parse("2026-12-25T12:00:00Z");
  const of = (year: number, counted?: { from: string; to: string }[]) =>
    uncounted({ year, days: [], counted }, now).map(({ from, to }) => `${from} ${to}`);
  expect(of(2026)).toEqual([]);
  expect(of(2026, [{ from: "2026-01-01", to: "2026-12-24" }])).toEqual([]);
  // The last two days may still come, and nothing after today is missing.
  expect(of(2026, [{ from: "2026-11-03", to: "2026-12-22" }])).toEqual([
    "2026-01-01 2026-11-02",
    "2026-12-23 2026-12-23",
  ]);
  expect(
    of(2025, [
      { from: "2025-02-01", to: "2025-02-28" },
      { from: "2025-03-02", to: "2025-12-30" },
    ]),
  ).toEqual(["2025-01-01 2025-01-31", "2025-03-01 2025-03-01", "2025-12-31 2025-12-31"]);
  expect(of(2025, [])).toEqual(["2025-01-01 2025-12-31"]);
  // Just after New Year, nothing of the new one is missing yet.
  expect(uncounted({ year: 2027, days: [], counted: [] }, Date.parse("2027-01-01T12:00:00Z"))).toEqual([]);
});

it("begins with a year that has a day away", () => {
  const taken = {
    year: 2027,
    days: [day("2027-01-02", { counts: null, correction: { reason: "Was home" } })],
  };
  const last = { year: 2026, days: [day("2026-12-03")] };
  expect(yearOf([taken, last])).toBe(last);
  expect(yearOf([taken])).toBe(taken);
  expect(yearOf([])).toBeUndefined();
});

it("reads the year's PDF", async () => {
  const { client, asked } = serving(
    () => new Response("%PDF", { headers: { "content-type": "application/pdf" } }),
  );
  expect(await (await (await awayPdf(client, "d1", 2025)).blob()).text()).toBe("%PDF");
  expect(asked[0]?.url).toBe("https://fleet.example.com/v1/drivers/d1/days-away/pdf?year=2025");
});

it("shows every line of a statement, also of a kind it doesn't know", () => {
  const lines = ["trip_pay", "per_diem", "per_diem_excess", "deduction", "something_new"].map((kind) => ({
    kind,
  })) as unknown as Settlement["lines"];
  expect(grouped(lines).map(({ name, lines }) => [name, lines.length])).toEqual([
    ["Trips", 1],
    ["Tax-free per diem", 1],
    ["Taxable per diem", 1],
    ["Deductions", 1],
    ["Other", 1],
  ]);
});

it("shows per diem out of a fixed total as pay, less per diem, then per diem added back", () => {
  const line = (kind: string, amount: number, more = {}) => ({
    kind,
    amount,
    driverId: "d1",
    detail: null,
    ...more,
  });
  // The order of a server is not relied on.
  const lines = [
    line("adjustment", -320, { detail: { perDiemFromPay: true } }),
    line("trip_pay", 1000.1),
    line("trip_pay", 500.2),
    line("trip_pay", 90, { driverId: "hired" }),
    line("per_diem", 320),
    line("adjustment", 25),
    line("minimum_pay", 40),
    line("minimum_pay_credit", -5),
  ] as unknown as Settlement["lines"];
  expect(grouped(lines).map(({ name, lines }) => [name, ...lines.map(({ amount }) => amount)])).toEqual([
    ["Trips", 1000.1, 500.2, 90, -320],
    ["Tax-free per diem", 320],
    ["Minimum pay", 40, -5],
    ["Adjustments", 25],
  ]);
  expect(wagesLeft({ driverId: "d1", lines })).toBe(1180.3);
  // Nothing was taken out: the trips are what they are.
  expect(wagesLeft({ driverId: "d1", lines: lines.slice(1) })).toBeUndefined();
});

it("words per diem shortly, also as an older server wrote it, and leaves other lines as they are", () => {
  const says = (kind: string, detail: unknown = null, description = "As written") =>
    wording({ kind, detail, description, occurredOn: "2026-12-26" } as never);
  expect(says("adjustment", { perDiemFromPay: true })).toEqual({ says: "Less per diem" });
  expect(says("per_diem_excess")).toEqual({ says: "Over the IRS limit" });
  expect(says("per_diem_excess", { irsLimit: 360 })).toEqual({ says: "Over the $360.00 IRS limit" });
  const diem = (text: string) => says("per_diem", null, text).says;
  expect(diem("Per diem, 5 days away paid as 4.5 at $80.00")).toBe("Per diem, 4.5 days at $80.00");
  expect(diem("Per diem, 2 days away paid as 1 at $80.00")).toBe("Per diem, 1 day at $80.00");
  expect(diem("Per diem, 4 days at $80.00")).toBe("Per diem, 4 days at $80.00");
  expect(diem("Per diem, 2,500 miles at $0.16")).toBe("Per diem, 2,500 miles at $0.16");
  expect(says("adjustment")).toEqual({ says: "As written", on: "2026-12-26" });
});
