import { appointment, cityOf, kindOf, running, type Stop, type Trip } from "./model.js";
import { streetOf } from "./Site.js";

// What the driver last saw of each trip, so that a change by the office is shown as old beside new. The
// server says only that something changed. Times the driver records, and ETAs, are left out.

export const SEEN_KEY = "olliefms-driver.seen";
/** Whose it is. It outlasts a sign-in that ended by itself, for the same person's return. */
export const SEEN_BY_KEY = "olliefms-driver.seen-by";

interface SeenStop {
  id: string;
  /** "Pickup, Tolliver Foods" */
  title: string;
  city: string;
  /** Not in a look kept before the app knew it, like the truck and trailers. */
  street?: string;
  place: string;
  appointmentStart: string | null;
  appointmentEnd: string | null;
  unscheduled: boolean;
  timezone: string;
  number: string | null;
  notes: string;
}
export interface Seen {
  number: string;
  stops: SeenStop[];
  notes: string;
  truck?: string;
  trailers?: string;
}

const noted = (stop: Stop): string =>
  [stop.load?.specialInstructions, stop.notes, stop.facility?.driverInstructions].filter(Boolean).join("\n");

export const look = (trip: Trip): Seen => ({
  number: trip.tripNumber,
  notes: trip.notes ?? "",
  truck: trip.truck?.unitNumber ?? "",
  trailers: trip.trailers.map(({ unitNumber }) => unitNumber).join(", "),
  stops: running(trip).map((stop) => ({
    id: stop.id,
    title: `${kindOf(stop)}, ${stop.name}`,
    city: cityOf(stop),
    street: stop.facility ? streetOf(stop.facility) : "",
    place: stop.facility?.id ?? stop.name,
    appointmentStart: stop.appointmentStart,
    appointmentEnd: stop.appointmentEnd,
    unscheduled: stop.unscheduled,
    timezone: stop.timezone,
    number: stop.reference,
    notes: noted(stop),
  })),
});

export interface Change {
  what:
    | "Added"
    | "Removed"
    | "Moved"
    | "New place"
    | "New address"
    | "New name"
    | "New number"
    | "Notes"
    | "Trip notes"
    | "New order"
    | "New truck"
    | "New trailer";
  /** The stop, where it is about one. */
  title?: string;
  was?: string;
  now?: string;
}

/** The changes between two looks, in the order of the stops. */
export function changes(was: Seen, now: Seen): Change[] {
  const before = new Map(was.stops.map((stop) => [stop.id, stop]));
  const after = new Set(now.stops.map(({ id }) => id));
  const out: Change[] = [];
  if (was.truck !== undefined && was.truck !== now.truck)
    out.push({ what: "New truck", was: was.truck || "None", now: now.truck || "None" });
  if (was.trailers !== undefined && was.trailers !== now.trailers)
    out.push({ what: "New trailer", was: was.trailers || "None", now: now.trailers || "None" });
  for (const stop of now.stops) {
    const old = before.get(stop.id);
    const { title } = stop;
    if (!old) {
      out.push({ what: "Added", title, now: [stop.city, appointment(stop)].filter(Boolean).join(", ") });
      continue;
    }
    if (old.place !== stop.place)
      out.push({ what: "New place", title, was: `${old.title}, ${old.city}`, now: stop.city });
    else {
      if (old.title !== title) out.push({ what: "New name", was: old.title, now: title });
      if (old.street !== undefined && old.street !== stop.street)
        out.push({ what: "New address", title, was: old.street, now: stop.street || "None" });
    }
    if (old.appointmentStart !== stop.appointmentStart || old.appointmentEnd !== stop.appointmentEnd)
      out.push({ what: "Moved", title, was: appointment(old), now: appointment(stop) });
    // The server hides a stop's number from drivers in some states, which is no news.
    if (stop.number && old.number !== stop.number)
      out.push({ what: "New number", title, ...(old.number ? { was: old.number } : {}), now: stop.number });
    if (old.notes !== stop.notes) out.push({ what: "Notes", title, now: stop.notes || "Removed" });
  }
  for (const stop of was.stops)
    if (!after.has(stop.id))
      out.push({ what: "Removed", title: stop.title, was: `${stop.city}, ${appointment(stop)}` });
  const order = (stops: SeenStop[], other: Set<string>) =>
    stops
      .map(({ id }) => id)
      .filter((id) => other.has(id))
      .join();
  if (order(was.stops, after) !== order(now.stops, new Set(before.keys())))
    out.push({ what: "New order", now: now.stops.map(({ title }) => title).join("\n") });
  if (was.notes !== now.notes) out.push({ what: "Trip notes", now: now.notes || "Removed" });
  return out;
}

type All = Record<string, Seen>;
const listeners = new Set<() => void>();
let raw: string | null = null;
let all: All = {};

/** Every trip the driver has seen, by id. The same object until something in it changes. */
export function readSeen(): All {
  const kept = localStorage.getItem(SEEN_KEY);
  if (kept !== raw) {
    raw = kept;
    try {
      all = JSON.parse(kept ?? "{}");
    } catch {
      all = {};
    }
  }
  return all;
}
/** Before anything of it is shown: what somebody else saw is thrown away. */
export function claimSeen(person: string) {
  if (localStorage.getItem(SEEN_BY_KEY) === person) return;
  localStorage.removeItem(SEEN_KEY);
  localStorage.setItem(SEEN_BY_KEY, person);
}
export function setSeen(id: string, seen: Seen | undefined) {
  const { [id]: _, ...rest } = readSeen();
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify(seen ? { ...rest, [id]: seen } : rest));
  } catch {
    // Full. The change is shown again next time.
  }
  for (const listener of listeners) listener();
}
export function onSeen(listener: () => void): () => void {
  listeners.add(listener);
  addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    removeEventListener("storage", listener);
  };
}

/** One line for the banner over the trip. */
export function sayChanges(list: Change[]): string {
  const [first] = list;
  if (!first) return "";
  if (list.length > 1) return `${list.length} changes`;
  const about = first.title ? `, ${first.title}` : "";
  return `${first.what}${about}${first.what === "Moved" ? `: ${first.now}` : ""}`;
}
