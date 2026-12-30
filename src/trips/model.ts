import type { Result } from "@olliefms/sdk";
import type { Entry } from "../outbox.js";
import { clock, dayOf, duration, MINUTE, when } from "../time.js";

export type Trip = Result<"trips.get">;
export type Stop = NonNullable<Trip["stops"]>[number];
export type Status = Trip["status"];
export type Tone = "good" | "watch" | "plain";

/** What the driver has ahead. */
export const OPEN: Status[] = ["planned", "assigned", "dispatched", "in_transit"];

const KIND: Record<Stop["type"], string> = {
  pickup: "Pickup",
  delivery: "Delivery",
  relay: "Relay",
  empty_move: "Empty move",
  fuel: "Fuel",
  terminal: "Terminal",
  maintenance: "Shop",
  waypoint: "Waypoint",
};
export const kindOf = (stop: Stop): string => KIND[stop.type];
export const kindName = (type: string): string =>
  Object.hasOwn(KIND, type) ? KIND[type as Stop["type"]] : type;

export const SERVICE: Record<NonNullable<Stop["serviceType"]>, string> = {
  pre_loaded: "Preloaded",
  live_load: "Live load",
  live_unload: "Live unload",
  drop_and_hook: "Drop and hook",
  relay: "Relay",
};
const ISSUES: Record<Stop["facilityIssues"][number], string> = {
  closed: "Closed at the scheduled time",
  appointment_required: "Appointment required, none scheduled",
};

/** Sent out and not finished: the driver can record times on it. */
export const isUnderWay = (trip: Trip): boolean =>
  trip.status === "dispatched" || trip.status === "in_transit";

/** The stops the truck makes. */
export const running = (trip: Trip): Stop[] => (trip.stops ?? []).filter(({ skipped }) => !skipped);
export const currentStop = (trip: Trip): Stop | undefined =>
  running(trip).find(({ actualDeparture }) => !actualDeparture);
/** Whether leaving a trip's last stop finishes it. The server keeps one open that only passes a waypoint. */
export const endsTrip = (last: Stop | undefined): boolean => !!last && last.type !== "waypoint";
export const cityOf = (stop: Stop): string =>
  stop.facility ? `${stop.facility.city}, ${stop.facility.state}` : "";

/** "Dallas to Memphis" */
export function routeName(trip: Trip): string {
  const stops = running(trip);
  const place = (stop: Stop) => stop.facility?.city ?? stop.name;
  const [first, last] = [stops[0], stops.at(-1)];
  if (!first || !last) return trip.tripNumber;
  return stops.length === 1 ? first.name : `${place(first)} to ${place(last)}`;
}

/** The number to say at the gate, with its usual name. */
export function numberOf(stop: Stop): string | undefined {
  if (!stop.reference) return undefined;
  const name = stop.type === "pickup" ? "Pickup" : stop.type === "delivery" ? "Delivery" : "Reference";
  return `${name} # ${stop.reference}`;
}

/** Minutes past the end of the appointment, less than 0 before it. */
export function pastDue(
  { appointmentStart, appointmentEnd }: { appointmentStart?: string | null; appointmentEnd?: string | null },
  at: string,
): number | undefined {
  const due = appointmentEnd ?? appointmentStart;
  return due ? Math.round((Date.parse(at) - Date.parse(due)) / MINUTE) : undefined;
}

/** "8:00 am", or "8:00 am to 10:00 am", with the day unless it is today. */
export function appointment(
  stop: Pick<Stop, "appointmentStart" | "appointmentEnd" | "timezone" | "unscheduled">,
  now = Date.now(),
): string {
  const { appointmentStart: start, appointmentEnd: end, timezone } = stop;
  if (!start) return stop.unscheduled ? "Not set" : "None";
  const from = when(start, timezone, now);
  if (!end || end === start) return from;
  const sameDay = dayOf(start, timezone) === dayOf(end, timezone);
  return `${from} to ${sameDay ? clock(end, timezone) : when(end, timezone, now)}`;
}
export const appointmentName = (stop: Stop): string =>
  stop.appointmentKind === "fcfs" ? "First come" : "Appointment";

/** What the server makes of a stop's arrival, or of its ETA before that: minutes late, or not known here. */
export const lateBy = (stop: Stop): number | null =>
  stop.actualArrival ? stop.lateMinutes : stop.runningLateMinutes;

/**
 * "20 min early", against the end of the appointment. Only the server says late: a customer can allow some
 * time past the appointment, which a driver isn't told. Without its word this gives the bare difference.
 */
export function against(
  stop: Stop,
  at: string,
  late: number | null,
): { says: string; tone: Tone } | undefined {
  const past = pastDue(stop, at);
  if (past === undefined) return undefined;
  if (past > 0)
    return late
      ? { says: `${duration(late)} late`, tone: "watch" }
      : { says: `${duration(past)} after`, tone: "plain" };
  // Inside a window, early only means that it is waiting for nothing.
  const early = -(pastDue({ appointmentStart: stop.appointmentStart ?? stop.appointmentEnd }, at) ?? 0);
  if (early <= 0) return { says: "On time", tone: "good" };
  return { says: `${duration(early)} early`, tone: "good" };
}

/** What could go wrong at a stop still ahead. */
export function warnings(stop: Stop, now = Date.now()): string[] {
  if (stop.actualArrival || stop.skipped) return [];
  return [
    ...(stop.etaOpensAt ? [`Closed at your ETA, opens ${when(stop.etaOpensAt, stop.timezone, now)}`] : []),
    ...stop.facilityIssues.map((issue) => ISSUES[issue]),
  ];
}

/** Whether the driver may still set a stop's times: until a later stop is reached. */
export function mayRecord(trip: Trip, stop: Stop): boolean {
  const stops = running(trip);
  const at = stops.findIndex(({ id }) => id === stop.id);
  if (at < 0 || !(isUnderWay(trip) || (trip.status === "delivered" && stop.actualArrival))) return false;
  return (
    !stops.slice(at + 1).some(({ actualArrival }) => actualArrival) &&
    !!(stop.actualArrival || currentStop(trip)?.id === stop.id)
  );
}

/** A trip as it is with what the driver entered and the server doesn't have yet. */
export function withEntries(trip: Trip, entries: Entry[]): Trip {
  const mine = entries.filter((entry) => entry.trip === trip.id && !entry.problem);
  if (!mine.length || !trip.stops) return trip;
  const stops = trip.stops.map((stop) => {
    let next = stop;
    for (const { stop: id, what, undone } of mine) {
      if (id !== stop.id) continue;
      if (what.kind !== "time" && what.kind !== "delay") continue;
      const to = what.kind === "delay" ? null : undone ? what.was : what.to;
      if (what.kind === "delay")
        next = what.eta ? { ...next, eta: what.eta, etaOpensAt: null, runningLateMinutes: null } : next;
      else if (what.field === "actualArrival")
        next = { ...next, actualArrival: to, arrivalSource: to ? "manual" : null, lateMinutes: null };
      else next = { ...next, actualDeparture: to, departureSource: to ? "manual" : null };
    }
    return next;
  });
  const next = { ...trip, stops };
  if (!["dispatched", "in_transit", "delivered"].includes(trip.status)) return next;
  const live = running(next);
  const started = (live.find(({ type }) => type === "pickup") ?? live[0])?.actualDeparture;
  const over = !currentStop(next) && endsTrip(live.at(-1));
  return { ...next, status: !started ? "dispatched" : over ? "delivered" : "in_transit" };
}

const starts = (trip: Trip): number => {
  const first = currentStop(trip) ?? running(trip)[0];
  const at = first && (first.actualArrival ?? first.eta ?? first.appointmentStart);
  return at ? Date.parse(at) : Number.POSITIVE_INFINITY;
};

/** The trip being run, those after it, and the one last finished. */
export function inOrder(trips: Trip[]): { current?: Trip; next: Trip[]; last?: Trip } {
  const ahead = trips.filter(({ status }) => status !== "delivered").sort((a, b) => starts(a) - starts(b));
  const begun = (trip: Trip) => running(trip).some(({ actualArrival }) => actualArrival);
  const current = ahead.find((trip) => isUnderWay(trip) && begun(trip)) ?? ahead.find(isUnderWay);
  const ended = (trip: Trip) => running(trip).at(-1)?.actualDeparture ?? "";
  const last = trips
    .filter(({ status }) => status === "delivered")
    .sort((a, b) => Date.parse(ended(b)) - Date.parse(ended(a)))[0];
  return {
    ...(current ? { current } : {}),
    next: ahead.filter((trip) => trip !== current),
    ...(last ? { last } : {}),
  };
}

export const milesOf = (trip: Trip): number | undefined => {
  const { loadedMiles, deadheadMiles } = trip;
  return loadedMiles === null && deadheadMiles === null
    ? undefined
    : Math.round((loadedMiles ?? 0) + (deadheadMiles ?? 0));
};
