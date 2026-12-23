import { type Entry, outbox, type TimeField, type What } from "../outbox.js";
import { say } from "../shell/said.js";
import { clock } from "../time.js";
import type { Stop, Trip } from "./model.js";

const about = (trip: Trip, stop: Stop) => ({
  trip: trip.id,
  tripNumber: trip.tripNumber,
  stop: stop.id,
  stopName: stop.name,
  timezone: stop.timezone,
});

/** Takes an entry back. Once the server has it, the time before it is entered again. */
async function undo(entry: Entry) {
  if (await outbox.takeBack(entry.id)) return;
  const { what, trip, tripNumber, stop, stopName, timezone } = entry;
  if (what.kind !== "time") return;
  await outbox.add({
    trip,
    tripNumber,
    stop,
    stopName,
    timezone,
    what: { kind: "time", field: what.field, to: what.was, was: what.to },
  });
}

/** Records when the driver came to a stop or left it, or clears it. */
export async function recordTime(trip: Trip, stop: Stop, field: TimeField, at: number | null, words: string) {
  const to = at === null ? null : new Date(at).toISOString();
  const entry = await outbox.add({
    ...about(trip, stop),
    what: { kind: "time", field, to, was: stop[field] },
  });
  say(at === null ? words : `${words} ${clock(at, stop.timezone)}`, () => void undo(entry));
}

export async function reportDelay(trip: Trip, stop: Stop, what: Omit<What & { kind: "delay" }, "kind">) {
  await outbox.add({ ...about(trip, stop), what: { kind: "delay", ...what } });
  say(navigator.onLine ? "Sending to dispatch" : "Saved, sends when you have signal");
}
