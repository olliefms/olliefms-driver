import { OllieApiError, type OllieClient } from "@olliefms/sdk";
import { useQuery } from "@tanstack/react-query";
import { useApp, useMe } from "../context.js";
import { can } from "../may.js";
import { money } from "../ui/money.js";
import { call, QUICK } from "./calls.js";
import { dated } from "./model.js";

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
  excused: string | null;
}
export interface Measured {
  measure: string;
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
  musts: { measure: string; goal: number; met: boolean }[];
  base: Part | null;
  extras: {
    measure: string;
    goal: number | null;
    part: Part | null;
    next: { goal: number; basis: Basis; rate: number } | null;
  }[];
  measured: Measured[];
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
export async function readBonuses(client: OllieClient, driver: string): Promise<Bonuses> {
  try {
    return await call<Bonuses>(client, "drivers.bonuses", driver, {}, QUICK);
  } catch (e) {
    if (e instanceof OllieApiError && e.status === 404) return { current: [], waiting: [], decided: [] };
    throw e;
  }
}

export function useBonuses() {
  const { client } = useApp().session;
  const me = useMe();
  const driver = me.driverProfileId;
  return useQuery({
    queryKey: ["statements", "bonuses", driver],
    enabled: !!driver && can(me, "settlements.list"),
    retry: false,
    queryFn: () => readBonuses(client, driver as string),
  });
}

export const anyOf = ({ current, waiting, decided }: Bonuses): boolean =>
  current.length + waiting.length + decided.length > 0;

/** Those that are kept score of, apart from the ones that only have a day to come. */
export const running = ({ current }: Bonuses) => current.filter(({ program }) => program.period !== "event");

const cents = (n: number) => Math.round(n * 100);
/** What the driver has so far in what is still going on. Undefined where nothing is. */
export function soFar(all: Bonuses): number | undefined {
  const list = running(all);
  return list.length ? list.reduce((sum, { result }) => sum + cents(result.soFar), 0) / 100 : undefined;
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
/** A measure of a newer server goes by the server's own name for it. */
export const nameOf = (measure: string): string => {
  const words = measure.replaceAll("_", " ");
  return MEASURES[measure]?.name ?? words[0]?.toUpperCase() + words.slice(1);
};
const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });
const inUnit = (measure: string, n: number) => `${number.format(n)}${MEASURES[measure]?.unit ?? ""}`;
export const goalOf = (measure: string, goal: number): string =>
  `${MEASURES[measure]?.most ? "Max" : "Goal"} ${inUnit(measure, goal)}`;
export function readingOf(measure: string, all: Measured[]): string {
  const one = all.find((m) => m.measure === measure);
  if (!one || one.value === null) return "None yet";
  return `${inUnit(measure, one.value)}${one.of ? ` (${one.good} of ${one.of})` : ""}`;
}

// A rate can be a part of a cent: $0.015 a mile.
const fine = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 4,
});
export function rateOf({ basis, rate }: { basis: Basis; rate: number }): string {
  if (basis === "per_mile") return `${fine.format(rate)} a mile`;
  return basis === "percent" ? `${number.format(rate)}% of trip pay` : money(rate);
}

/** "Q4 2026", "December 2026" or "2026", or the day of something that happened. */
export function periodOf({ from, to }: Pick<Span, "from" | "to">): string {
  if (from === to) return dated(from);
  const year = from.slice(0, 4);
  const [first, last] = [from, to].map((day) => Number(day.slice(5, 7))) as [number, number];
  if (last - first === 11) return year;
  if (last - first === 2) return `Q${last / 3} ${year}`;
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long", year: "numeric" }).format(
    new Date(`${from}T00:00:00Z`),
  );
}

/** What counted against the driver, or would have without the office's excuse. */
export const marks = ({ measured }: Score) =>
  measured.flatMap((one) =>
    [...one.against, ...one.excused].map((item) => ({ measure: one.measure, ...item })),
  );
const hours = (n: number) => (n < 48 ? `${number.format(n)} hours` : `${Math.floor(n / 24)} days`);
export function markOf({ measure, late, tripNumber, place }: ReturnType<typeof marks>[number]) {
  const how =
    measure === "on_time_percent"
      ? `${late} min late`
      : measure === "paperwork_percent"
        ? late === null
          ? "No POD"
          : `POD after ${hours(late)}`
        : measure === "inspections_percent"
          ? "No inspection report"
          : nameOf(measure);
  return { how, where: [tripNumber, place].filter(Boolean).join(", ") };
}
