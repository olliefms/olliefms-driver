import type { Result } from "@olliefms/sdk";
import type { Entry } from "../outbox.js";
import { here } from "../time.js";
import { appointment, kindName, kindOf, SERVICE, type Trip } from "./model.js";

// What the office changed on a trip since the driver last confirmed it, as the server works it out.

export type Item = Result<"me.tripChanges">["items"][number];
type Given = Item["changes"][number];
/** Servers before 13553ff leave out the zone and the kind of stop. */
type Side = NonNullable<Given["was"]> & { timezone?: string | null };
type Told = Omit<Given, "was" | "now"> & { stopType?: string | null; was: Side | null; now: Side | null };

export interface Change {
  /** One of a kind in its list. */
  id: string;
  /** "Moved" */
  what: string;
  /** The stop, where it is about one. */
  title?: string;
  was?: string;
  now?: string;
}

export interface News {
  item: Item;
  id: string;
  number: string;
  /** What "Got it" is said to. A change made meanwhile has a higher one, and asks again. */
  version: number;
  /** Empty where the whole trip went. */
  changes: Change[];
  over?: string;
}

const OVER: Record<Exclude<Item["what"], "changed">, string> = {
  cancelled: "canceled",
  tonu: "canceled, TONU",
  taken_back: "taken back",
  reassigned: "no longer yours",
};

const NAMES: Record<Told["what"], string> = {
  truck: "New truck",
  trailers: "New trailer",
  drivers: "Drivers",
  trip_notes: "Trip notes",
  stop_added: "Added",
  stop_removed: "Removed",
  stop_order: "New order",
  stop_type: "New type",
  stop_name: "New name",
  facility: "New place",
  address: "New address",
  appointment: "Moved",
  service_type: "Service",
  reference: "New number",
  hazmat: "Hazmat",
  instructions: "Notes",
};

const KINDS = { fcfs: "First come", appointment: "Appointment" };

/** What the words are made with: the trip as it is now, and the time of reading. */
interface Seen {
  trip: Trip | undefined;
  at: number;
}
const OFFSET = /[+-]\d\d:\d\d$/;

const COMMON = [
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "America/Phoenix",
  "America/Halifax",
  "America/Anchorage",
  "Pacific/Honolulu",
];

/**
 * The zone a time was given in, where the server doesn't say. The stop's own, unless the clock says otherwise: the
 * stop has moved, or is gone. Then it is one with the same clock.
 */
function zoneOf(iso: string | null, stop: string | null, trip: Trip | undefined): string {
  const stops = trip?.stops ?? [];
  const same = stops.find(({ id }) => id === stop);
  if (!iso) return same?.timezone ?? here;
  const offset = OFFSET.exec(iso)?.[0];
  const near = [...(same ? [same.timezone] : []), ...stops.map(({ timezone }) => timezone), here, ...COMMON];
  return near.find((zone) => offsetAt(iso, zone) === offset) ?? here;
}
function offsetAt(iso: string, timeZone: string): string | undefined {
  const name = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" })
    .formatToParts(new Date(iso))
    .find(({ type }) => type === "timeZoneName")?.value;
  return name === "GMT" ? "+00:00" : name?.slice(3);
}

const timesOf = (side: Side, stop: string | null, { trip, at }: Seen): string =>
  appointment(
    {
      appointmentStart: side.start,
      appointmentEnd: side.end,
      unscheduled: side.appointmentKind === "to_schedule",
      timezone: side.timezone ?? zoneOf(side.start, stop, trip),
    },
    at,
  );

/** The same with how it is booked. */
function bookedOf(side: Side | null, stop: string | null, seen: Seen): string | undefined {
  const kind = side?.appointmentKind;
  if (!side || !kind || kind === "to_schedule") return side ? timesOf(side, stop, seen) : undefined;
  return `${KINDS[kind]}, ${timesOf(side, stop, seen)}`;
}

function wordsOf({ what, stopId, stopName }: Told, side: Side | null, seen: Seen) {
  if (!side) return undefined;
  const { text } = side;
  if (what === "stop_added" || what === "stop_removed") {
    // The place is named again where the stop has a name of its own.
    const place = text?.startsWith(`${stopName}, `) ? text.slice(`${stopName}, `.length) : text;
    return [place, timesOf(side, stopId, seen)].filter(Boolean).join(", ");
  }
  if (what === "appointment") return timesOf(side, stopId, seen);
  if (!text) return undefined;
  if (what === "stop_type") return kindName(text);
  if (what === "service_type") return Object.hasOwn(SERVICE, text) ? SERVICE[text as never] : text;
  if (what === "hazmat") return text === "yes" ? "Yes" : "No";
  return text;
}

function changeOf(told: Told, seen: Seen): Change {
  let what = NAMES[told.what] ?? "Changed";
  let [was, now] = [wordsOf(told, told.was, seen), wordsOf(told, told.now, seen)];
  if (told.what === "appointment" && told.was?.appointmentKind !== told.now?.appointmentKind) {
    if (was === now) what = "Appointment";
    [was, now] = [told.was, told.now].map((side) => bookedOf(side, told.stopId, seen));
  }
  // Long, and read as they are now. The new order says it all too.
  if (["trip_notes", "instructions", "stop_order"].includes(told.what)) was = undefined;
  if (!now && told.what !== "stop_removed") now = was ? "None" : "Removed";
  // A yard can be both the pickup and the delivery. From an older server, one that is gone has only its name.
  const stop = seen.trip?.stops?.find(({ id }) => id === told.stopId);
  const kind = stop ? kindOf(stop) : told.stopType && kindName(told.stopType);
  const title = told.stopName && [kind, told.stopName].filter(Boolean).join(", ");
  return {
    id: `${told.what} ${told.stopId}`,
    what,
    ...(title ? { title } : {}),
    ...(was ? { was } : {}),
    ...(now ? { now } : {}),
  };
}

export const newsOf = (item: Item, trip: Trip | undefined, at = Date.now()): News => ({
  item,
  id: item.tripId,
  number: item.tripNumber,
  version: item.version,
  changes: item.changes.map((told) => changeOf(told, { trip, at })),
  // One this app doesn't know yet has no changes to show, but is no less over.
  ...(item.what === "changed" ? {} : { over: OVER[item.what] ?? "changed" }),
});

/** Those the driver hasn't said "Got it" to, counting one that waits to be sent. */
export const unconfirmed = (items: Item[], entries: Entry[]): Item[] =>
  items.filter(
    (item) =>
      !entries.some(
        ({ trip, what, problem }) =>
          trip === item.tripId && what.kind === "got" && what.version >= item.version && !problem,
      ),
  );

/** One line for the banner over the trip. */
export function sayChanges(list: Change[]): string {
  const [first] = list;
  if (!first) return "";
  if (list.length > 1) return `${list.length} changes`;
  const about = first.title ? `, ${first.title}` : "";
  return `${first.what}${about}${first.what === "Moved" ? `: ${first.now}` : ""}`;
}
