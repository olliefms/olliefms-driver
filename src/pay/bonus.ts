import { OllieApiError, type OllieClient, type RequestOptions } from "@olliefms/sdk";
import { useQuery } from "@tanstack/react-query";
import { useApp, useMe } from "../context.js";
import { can } from "../may.js";
import { addDays, daysBetween, days as daysOf, duration } from "../time.js";
import { money } from "../ui/money.js";
import { call, QUICK } from "./calls.js";
import { dated, inYear } from "./model.js";

// The driver's bonuses, as the server keeps score of them.

type Basis = "per_mile" | "amount" | "percent";
interface Part {
  basis: Basis;
  rate: number;
  quantity: number;
  amount: number;
}
export interface Item {
  day: string;
  tripNumber: string | null;
  place: string | null;
  /** Minutes late, or the hours that paperwork took: null while it isn't in. */
  late: number | null;
  /** The safety record it is. */
  recordId?: string | null;
  excused: string | null;
}
// Fields with a question mark are missing from a server that has bonuses but not these yet.
export interface Measured {
  measure: string;
  /** Counted over so many days, as its must is, instead of the period. */
  days?: number | null;
  /** Null: nothing to measure yet. */
  value: number | null;
  good: number | null;
  of: number | null;
  against: Item[];
  excused: Item[];
}
export interface Score {
  /** Null while something is missing. */
  amount: number | null;
  soFar: number;
  waiting: { for: string; tripId?: string; tripNumber?: string; stopId?: string }[];
  musts: {
    measure: string;
    goal: number;
    days?: number | null;
    met: boolean;
    /** The first day it is met again if nothing more happens. */
    clearOn?: string | null;
  }[];
  base: Part | null;
  extras: {
    measure: string;
    goal: number | null;
    part: Part | null;
    next: { goal: number; basis: Basis; rate: number } | null;
  }[];
  measured: Measured[];
  /** Only so many days of a pay period count, and set amounts are for their share. */
  cut?: { days: number; of: number } | null;
  capped: boolean;
  noTrips: boolean;
  event: { on: string; day: string; about: string | null } | null;
}
interface Span {
  key: string;
  from: string;
  to: string;
}
export interface Running extends Span {
  program: { id: string; name: string; description: string | null; period: string };
  rules?: { base: { basis: Basis; rate: number } | null; maxAmount: number | null } | null;
  result: Score;
}
export interface Decided extends Span {
  id: string;
  programName: string;
  decision: "approved" | "declined";
  amount: number;
  reason: string | null;
  settledOn: { id: string; number: string | null } | null;
}
export interface Bonuses {
  current: Running[];
  waiting: Running[];
  decided: Decided[];
}

/** None from a server that has no bonuses yet. */
export async function readBonuses(
  client: OllieClient,
  driver: string,
  options?: RequestOptions,
): Promise<Bonuses> {
  try {
    return await call<Bonuses>(client, "drivers.bonuses", driver, {}, options);
  } catch (e) {
    if (e instanceof OllieApiError && e.status === 404) return { current: [], waiting: [], decided: [] };
    throw e;
  }
}

/** Quick for Pay, whose statements wait for it. The page of its own gives a slow server its time. */
export function useBonuses(options: RequestOptions | undefined = QUICK) {
  const { client } = useApp().session;
  const me = useMe();
  const driver = me.driverProfileId;
  return useQuery({
    queryKey: ["statements", "bonuses", driver],
    enabled: !!driver && can(me, "settlements.list"),
    retry: false,
    queryFn: () => readBonuses(client, driver as string, options),
  });
}

export const anyOf = ({ current, waiting, decided }: Bonuses): boolean =>
  current.length + waiting.length + decided.length > 0;

/** Those that are kept score of, apart from the ones that only have a day to come. */
export const running = ({ current }: Bonuses) => current.filter(({ program }) => program.period !== "event");

// Half a cent up, as the server rounds: 0.575 x 100 is 57.49999999999999 to a computer.
const cents = (n: number) => Math.round(Number((n * 100).toPrecision(12)));
const sum = (list: Running[]) => list.reduce((n, { result }) => n + cents(result.soFar), 0) / 100;
/** In one line: what is over and waits for the office, and what the driver has so far in what goes on. */
export function inShort(all: Bonuses): string {
  const [review, now] = [sum(all.waiting), sum(running(all))];
  return [
    ...(now || (!review && running(all).length) ? [`${money(now)} so far`] : []),
    ...(review ? [`${money(review)} in review`] : []),
  ].join(", ");
}

const MEASURES: Record<string, { name: string; unit?: "%" | " mpg"; most?: true }> = {
  miles: { name: "Miles" },
  trips: { name: "Trips" },
  loads: { name: "Loads" },
  on_time_percent: { name: "On time", unit: "%" },
  paperwork_percent: { name: "PODs on time", unit: "%" },
  inspections_percent: { name: "Trips inspected", unit: "%" },
  clean_inspections: { name: "Clean inspections" },
  preventable_accidents: { name: "Preventable accidents", most: true },
  violations: { name: "Violations", most: true },
  failed_inspections: { name: "Failed inspections", most: true },
  complaints: { name: "Complaints", most: true },
  fuel_mpg: { name: "Fuel", unit: " mpg" },
  idle_percent: { name: "Idling", unit: "%", most: true },
  speeding_events: { name: "Speeding", most: true },
  hard_braking_events: { name: "Hard braking", most: true },
  safety_score: { name: "Safety score" },
};
/** A count that never goes back down: over the limit is over for good. */
const forGood = (measure: string) => !!MEASURES[measure]?.most && !MEASURES[measure]?.unit;
/** A measure of a newer server goes by the server's own name for it. */
export const nameOf = (measure: string): string => {
  const words = measure.replaceAll("_", " ");
  return MEASURES[measure]?.name ?? words[0]?.toUpperCase() + words.slice(1);
};
const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const inUnit = (measure: string, n: number) => `${number.format(n)}${MEASURES[measure]?.unit ?? ""}`;
export const goalOf = (measure: string, goal: number): string =>
  `${MEASURES[measure]?.most ? "Max" : "Goal"} ${inUnit(measure, goal)}`;
const measuredOf = (all: Measured[], measure: string, days: number | null = null) =>
  all.find((one) => one.measure === measure && (one.days ?? null) === days);
export function readingOf(measure: string, all: Measured[], days?: number | null): string {
  const one = measuredOf(all, measure, days);
  if (!one || one.value === null) return "None yet";
  return `${inUnit(measure, one.value)}${one.of ? ` (${one.good} of ${one.of})` : ""}`;
}

// A rate can be a part of a cent: $0.015 a mile.
const fine = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 4,
});
const finest = new Intl.NumberFormat("en-US", { maximumFractionDigits: 4 });
export function rateOf({ basis, rate }: { basis: Basis; rate: number }, cut?: Score["cut"]): string {
  if (basis === "per_mile") return `${fine.format(rate)} a mile`;
  return basis === "percent"
    ? `${finest.format(rate)}% of trip pay`
    : money(cut ? cents((rate * cut.days) / cut.of) / 100 : rate);
}

export interface Target {
  measure: string;
  hint: string;
  reading: string;
  /** Where it isn't reached: for good, or still possible. */
  short?: "Missed" | "Not yet";
  /** For one that looks back over so many days: what was too much, and when it no longer counts. */
  since?: string[];
  clearOn?: string;
  good: boolean;
  pays?: number;
}
/** Every target of a bonus of a period, with what it asks and how the driver stands on it. */
export function targetsOf(
  { musts, extras, measured, cut }: Pick<Score, "musts" | "extras" | "measured" | "cut">,
  { from, to }: Pick<Span, "from" | "to">,
): Target[] {
  // The server never looks back over less than the whole period, whatever the target says.
  const period = daysBetween(from, to) + 1;
  // One must missed for good, and no extra pays any more.
  const lost = musts.some(({ measure, met }) => !met && forGood(measure));
  return [
    ...musts.map(
      ({ measure, goal, days, met, clearOn }): Target => ({
        measure,
        hint: `${goalOf(measure, goal)}${days && days > period ? ` in ${daysOf(days)}` : ""}, or no bonus`,
        reading: readingOf(measure, measured, days),
        short: met ? undefined : forGood(measure) ? "Missed" : "Not yet",
        good: met,
        ...(clearOn && {
          clearOn,
          since: [...new Set(measuredOf(measured, measure, days)?.against.map(({ day }) => day))],
        }),
      }),
    ),
    ...extras.map(({ measure, goal, part, next }): Target => {
      const rest = {
        measure,
        reading: readingOf(measure, measured),
        good: !!part,
        pays: part?.amount,
      };
      // The better steps of such a count are past: what matters is the limit to stay under.
      if (forGood(measure)) {
        const hint = goalOf(measure, goal ?? next?.goal ?? 0);
        return { ...rest, hint, short: goal === null ? "Missed" : undefined };
      }
      if (!next) return { ...rest, hint: goal === null ? "" : goalOf(measure, goal) };
      return { ...rest, hint: goalOf(measure, next.goal) + (lost ? "" : `: ${rateOf(next, cut)}`) };
    }),
  ];
}

const monthYear = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long", year: "numeric" });
/** "Q4 2026", "December 2026" or "2026"; "Dec 20 to 26" for a pay period; or the day of something that happened. */
export function periodOf({ from, to }: Pick<Span, "from" | "to">, now = new Date()): string {
  if (from === to) return dated(from, now);
  const year = from.slice(0, 4);
  const [first, last] = [from, to].map((day) => Number(day.slice(5, 7))) as [number, number];
  // Whole months of one year, or else any days that a company pays by.
  if (year === to.slice(0, 4) && from.endsWith("-01") && addDays(to, 1).endsWith("-01")) {
    if (last === first) return monthYear.format(new Date(`${from}T00:00:00Z`));
    if (last - first === 2 && last % 3 === 0) return `Q${last / 3} ${year}`;
    if (last - first === 11) return year;
  }
  const end = dated(to, now);
  return `${inYear(from)} to ${from.slice(0, 7) === to.slice(0, 7) ? end.slice(end.indexOf(" ") + 1) : end}`;
}

/** What counted against the driver, or would have without the office's excuse. */
export function marks({ measured }: Score) {
  const seen = new Set<string>();
  return measured
    .flatMap((one) => [...one.against, ...one.excused].map((item) => ({ measure: one.measure, ...item })))
    .filter(({ measure, recordId }) => {
      // Two targets that look back over other days can count the same record.
      const id = recordId && `${measure} ${recordId}`;
      return !id || (!seen.has(id) && seen.add(id));
    });
}
export function markOf({ measure, late, tripNumber, place }: ReturnType<typeof marks>[number]) {
  const how =
    measure === "on_time_percent"
      ? `${duration(late ?? 0)} late`
      : measure === "paperwork_percent"
        ? late === null
          ? "No POD"
          : `POD after ${duration(late * 60)}`
        : measure === "inspections_percent"
          ? "No inspection report"
          : nameOf(measure);
  return { how, where: [tripNumber, place].filter(Boolean).join(", ") };
}
