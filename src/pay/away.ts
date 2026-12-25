import {
  OllieApiError,
  type OllieClient,
  OPERATIONS,
  type OperationId,
  type RequestOptions,
} from "@olliefms/sdk";
import { useQuery } from "@tanstack/react-query";
import { useApp, useMe } from "../context.js";
import { can } from "../may.js";
import { addDays, dayOf } from "../time.js";

// The days a driver was away from home, as the server counts them for per diem and for taxes.

export interface AwayDay {
  day: string;
  /** What it is paid as. Null: not a day away. */
  counts: "leaving" | "full" | "returning" | null;
  /** Not certain, and nobody at the office has said yet. */
  needsReview: boolean;
  /** The town near where the day ended. */
  place: string | null;
  correction: { reason: string } | null;
}

export interface Dates {
  from: string;
  to: string;
}
export interface AwayYear {
  year: number;
  days: AwayDay[];
  /** The dates that were counted at all, oldest first. Unknown from a server before it could say. */
  counted?: Dates[];
}

// The SDK in vendor/ is from before these calls. Described to it here, they go out like any other: signed,
// tried again and with the same errors. Delete this once the SDK has them.
const read = { ...OPERATIONS["settlements.pdf"] };
const ADDED = {
  "drivers.daysAway.list": { ...read, path: "/v1/drivers/{id}/days-away", response: "json" },
  "drivers.daysAway.pdf": { ...read, path: "/v1/drivers/{id}/days-away/pdf" },
};
for (const [id, one] of Object.entries(ADDED))
  if (!(id in OPERATIONS)) Object.assign(OPERATIONS, { [id]: one });
const call = <T>(
  client: OllieClient,
  id: keyof typeof ADDED,
  driver: string,
  query: object,
  options?: RequestOptions,
) =>
  client.transport.call(id as OperationId, { path: { id: driver }, query } as never, options) as Promise<T>;

export const awayPdf = (client: OllieClient, driver: string, year: number) =>
  call<{ blob(): Promise<Blob> }>(client, "drivers.daysAway.pdf", driver, { year });

// Pay waits for these before it shows the statements, so that nothing moves under the thumb.
const QUICK: RequestOptions = { timeoutMs: 8_000, retry: false };

/** A year's days, newest first. None from a server that doesn't count them yet. */
export async function readAway(client: OllieClient, driver: string, year: number): Promise<AwayYear> {
  try {
    const { items, counted } = await call<{ items: AwayDay[]; counted?: Dates[] }>(
      client,
      "drivers.daysAway.list",
      driver,
      {
        from: `${year}-01-01`,
        to: `${year}-12-31`,
      },
      QUICK,
    );
    // One that was taken for a day away and isn't says something only where the office decided it.
    const days = items.filter((one) => one.counts || one.needsReview || one.correction).reverse();
    return { year, days, counted };
  } catch (e) {
    if (e instanceof OllieApiError && e.status === 404) return { year, days: [] };
    throw e;
  }
}

/** This year's and last year's, which is the one a tax return is about; only years with any. */
export function useAway() {
  const { client } = useApp().session;
  const me = useMe();
  const driver = me.driverProfileId;
  const thisYear = Number(dayOf(Date.now()).slice(0, 4));
  return useQuery({
    queryKey: ["statements", "away", driver, thisYear],
    // Those who may read the driver's statements may read these.
    enabled: !!driver && can(me, "settlements.list"),
    retry: false,
    queryFn: async () => {
      const years = [thisYear, thisYear - 1];
      const found = await Promise.all(years.map((year) => readAway(client, driver as string, year)));
      return found.filter(({ days }) => days.length);
    },
  });
}

/**
 * The dates of the year that weren't counted: no day away there says nothing. Like the server's PDF, it leaves
 * out the last two days, which may still be on their way.
 */
export function uncounted({ year, counted }: AwayYear, now = Date.now()): Dates[] {
  if (!counted) return [];
  const over = addDays(dayOf(now, "UTC"), -2);
  const end = over < `${year}-12-31` ? over : `${year}-12-31`;
  const gaps: Dates[] = [];
  let from = `${year}-01-01`;
  for (const one of counted) {
    if (one.from > from && from <= end) gaps.push({ from, to: addDays(one.from, -1) });
    const next = addDays(one.to, 1);
    if (next > from) from = next;
  }
  if (from <= end) gaps.push({ from, to: end });
  return gaps;
}

/** The year to begin with: the first with a day away, over one where the office only took some off. */
export const yearOf = <T extends { days: AwayDay[] }>(years: T[]): T | undefined =>
  years.find(({ days }) => tally(days).away) ?? years[0];

/** As the year's PDF counts them: a day in review is among them, one that isn't a day away is not. */
export function tally(days: AwayDay[]) {
  const full = days.filter(({ counts }) => counts === "full").length;
  const away = days.filter(({ counts }) => counts).length;
  return { away, full, partial: away - full, review: days.filter((one) => one.needsReview).length };
}

const month = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long" });
export function byMonth(days: AwayDay[]) {
  const months: { name: string; days: AwayDay[] }[] = [];
  for (const one of days) {
    const name = month.format(new Date(`${one.day}T00:00:00Z`));
    const last = months.at(-1);
    if (last?.name === name) last.days.push(one);
    else months.push({ name, days: [one] });
  }
  return months;
}
