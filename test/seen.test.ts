import { expect, it } from "vitest";
import { changes, look, sayChanges } from "../src/trips/seen.js";
import { stop, trip } from "./trips.js";

const T = (hour: number) => new Date(Date.UTC(2099, 11, 23, hour)).toISOString();
const a = stop("a", { appointmentStart: T(14) });
const b = stop("b", { appointmentStart: T(20) });

it("finds nothing in what the driver does", () => {
  const now = trip([{ ...a, actualArrival: T(14), eta: T(15) }, b], { status: "in_transit" });
  expect(changes(look(trip([a, b])), look(now))).toEqual([]);
});

it("names what was added, moved, taken off and written", () => {
  const now = trip(
    [stop("c", { appointmentStart: T(17) }), { ...b, appointmentStart: T(22), notes: "Dock 4" }],
    {
      notes: "Call first",
    },
  );
  const found = changes(look(trip([a, b])), look(now));
  expect(found.map(({ what, title }) => [what, title])).toEqual([
    ["Added", "Delivery, c"],
    ["Moved", "Delivery, b"],
    ["Notes", "Delivery, b"],
    ["Removed", "Delivery, a"],
    ["Trip notes", undefined],
  ]);
  expect(found[1]).toMatchObject({
    was: expect.stringContaining("2:00 pm"),
    now: expect.stringContaining("4:00 pm"),
  });
  expect(sayChanges(found)).toBe("5 changes");
});

it("tells a new order from a stop put between two", () => {
  expect(changes(look(trip([a, b])), look(trip([b, a]))).map(({ what }) => what)).toEqual(["New order"]);
  expect(changes(look(trip([a, b])), look(trip([a, stop("c"), b]))).map(({ what }) => what)).toEqual([
    "Added",
  ]);
});

it("names a new truck, trailer, stop name and address, but not where an older look has none", () => {
  const was = look(trip([a]));
  const now = look(
    trip([{ ...a, name: "Gate 2", facility: { ...a.facility, address: { line1: "9 Oak" } } } as typeof a], {
      truck: { unitNumber: "12" },
      trailers: [{ unitNumber: "53" }],
    } as never),
  );
  expect(changes(was, now).map(({ what }) => what)).toEqual([
    "New truck",
    "New trailer",
    "New name",
    "New address",
  ]);
  const { truck: _, trailers: __, ...older } = was;
  const stops = older.stops.map(({ street: _, ...rest }) => rest);
  expect(changes({ ...older, stops }, look(trip([a], { truck: { unitNumber: "12" } } as never)))).toEqual([]);
});
