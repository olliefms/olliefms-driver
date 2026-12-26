import { OllieApiError, type OllieClient } from "@olliefms/sdk";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { pageOfNotice } from "../src/notices/model.js";
import { createOutbox, type Entry, type Outcome, type What } from "../src/outbox.js";
import { sendEntry } from "../src/send.js";
import {
  type Defect,
  dueWords,
  type Equipment,
  missing,
  unseen,
  without,
  withWaiting,
} from "../src/truck/model.js";

const trailer = (id: string, unitNumber: string) => ({ id, unitNumber, type: "reefer", outOfService: false });
const truckOf = (trailers = [trailer("a", "53A")], more: object = {}) =>
  ({ truck: { id: "t", unitNumber: "12" }, trailers, defects: [], ...more }) as unknown as Equipment;
const entry = (what: What, more: Partial<Entry> = {}): Entry => ({
  id: "e",
  key: "k",
  owner: "dale",
  at: Date.now(),
  trip: "",
  tripNumber: "",
  stop: "",
  stopName: "",
  timezone: "",
  what,
  ...more,
});
const hook = (unit: string, more: object = {}): What => ({
  kind: "hook",
  truck: "t",
  unit,
  type: null,
  trailer: { unitNumber: unit, ...more },
});
const drop = (unit: string, id: string | null = null): What => ({
  kind: "drop",
  truck: "t",
  unit,
  type: null,
  trailer: id,
  named: id ? { trailerId: id } : { unitNumber: unit },
  facility: null,
});
const office = (now: Equipment, more: object = {}) => {
  const hookTrailers = vi.fn(async () => ({}));
  const client = { me: { equipment: async () => now, hookTrailers, ...more } } as unknown as OllieClient;
  return { client, hookTrailers };
};
const send = (client: OllieClient, one: Entry, pages?: ArrayBuffer[]) =>
  sendEntry(client, new QueryClient(), one, async () => pages);

it("shows the trailers as they are after what waits", () => {
  const units = (...what: What[]) =>
    withWaiting(
      truckOf(),
      what.map((one) => entry(one)),
    ).trailers.map(({ unitNumber }) => unitNumber);
  expect(units(hook("77"))).toEqual(["53A", "77"]);
  expect(units(hook("53a"))).toEqual(["53A"]);
  expect(units(drop("53A", "a"), hook("77"))).toEqual(["77"]);
  expect(units(hook("77"), drop("77"))).toEqual(["53A"]);
  const refused = [entry(hook("77"), { problem: "No." })];
  expect(withWaiting(truckOf(), refused).trailers).toHaveLength(1);
});

it("adds to the trailers the server has now, and leaves the others hooked", async () => {
  const { client, hookTrailers } = office(truckOf());
  expect(await send(client, entry(hook("77")))).toBe("done");
  expect(hookTrailers).toHaveBeenLastCalledWith(
    { trailers: [{ trailerId: "a" }, { unitNumber: "77" }] },
    { idempotencyKey: "k" },
  );
  await send(client, entry(drop("53A", "a")));
  expect(hookTrailers).toHaveBeenLastCalledWith({ trailers: [] }, { idempotencyKey: "k" });
});

it("changes nothing that is so already, and nothing on another truck", async () => {
  const { client, hookTrailers } = office(truckOf());
  const again = { ...hook("53A"), trailer: { trailerId: "a" } } as What;
  expect(await send(client, entry(again))).toBe("done");
  expect(await send(client, entry(drop("99", "z")))).toBe("done");
  const other = { ...drop("53A", "a"), truck: "old" } as What;
  expect(await send(client, entry(other))).toEqual({ refused: "You're in truck 12 now." });
  expect(hookTrailers).not.toHaveBeenCalled();
});

const defect: What = {
  kind: "defect",
  on: { truckId: "t" },
  unit: "12",
  category: "tires",
  description: "Flat",
  unsafe: true,
};
it("reports a defect first and its photos after, and once however long it took", async () => {
  const reportDefect = vi.fn(async () => ({ id: "d1" }));
  const { client } = office(truckOf(), { reportDefect });
  expect(await send(client, entry(defect))).toBe("done");
  const photo = [new ArrayBuffer(4)];
  expect(await send(client, entry(defect), photo)).toMatchObject({ next: { kind: "paper", defect: "d1" } });
  const at = Date.now() - 2 * 86_400_000;
  const had = {
    id: "d0",
    reportedBy: "dale",
    description: "Flat",
    reportedAt: new Date(at + 5).toISOString(),
  };
  const later = office(truckOf([], { defects: [had] }), { reportDefect });
  reportDefect.mockClear();
  expect(await send(later.client, entry(defect, { at, tried: true }), photo)).toMatchObject({
    next: { defect: "d0" },
  });
  expect(reportDefect).not.toHaveBeenCalled();
});

it("sends the photos of a defect on, though they go another way", async () => {
  const rows = new Map<string, Entry>();
  const box = createOutbox({
    all: async () => [...rows.values()],
    pages: async () => undefined,
    put: async (one) => !!rows.set(one.id, one),
    remove: async (id) => rows.delete(id),
  });
  const kinds: string[] = [];
  await box.open("dale", async ({ what }): Promise<Outcome> => {
    kinds.push(what.kind);
    if (what.kind !== "defect") return "done";
    return { next: { kind: "paper", type: "photo", label: "Photos", note: null, defect: "d" } };
  });
  await box.add(entry(defect));
  await vi.waitFor(() => expect(kinds).toEqual(["defect", "paper"]));
  await vi.waitFor(() => expect(box.entries()).toEqual([]));
});

it("lets go of having seen a defect that is repaired", async () => {
  const gone = new OllieApiError("me.acknowledgeDefect", 404, {});
  const { client } = office(truckOf(), { acknowledgeDefect: async () => Promise.reject(gone) });
  expect(await send(client, entry({ kind: "seen", defect: "d", words: "" }))).toBe("done");
});

it("asks the driver to look at the defects of others, until they have", () => {
  const one = (id: string, reportedBy: string, seenBy: string[] = []) =>
    ({
      id,
      reportedBy,
      acknowledgements: seenBy.map((principalId) => ({ principalId })),
    }) as unknown as Defect;
  const defects = [one("mine", "dale"), one("seen", "x", ["dale"]), one("new", "x", ["y"]), one("said", "x")];
  const truck = withWaiting(truckOf([], { defects }), []);
  const said = [entry({ kind: "seen", defect: "said", words: "" })];
  expect(unseen(truck, { id: "dale" }, said).map(({ id }) => id)).toEqual(["new"]);
});

it("says when service is due", () => {
  const due = (more: object) => dueWords({ dueOn: null, daysLeft: null, milesLeft: null, ...more } as never);
  expect(due({ milesLeft: 1200 })).toBe("In 1,200 mi");
  expect(due({ milesLeft: -30, dueOn: "2026-12-01", daysLeft: -22 })).toBe("30 mi over, Due Dec 1, 2026");
});

it("opens the driver's own page for a paper that runs out", () => {
  const notice = { path: "/compliance/records/x", payload: { selfPath: "/me/permit-book" } };
  expect(pageOfNotice(notice)).toBe("/truck/permits");
  expect(pageOfNotice({ path: "/drivers/x", payload: { selfPath: "/me/driver" } })).toBe("/license");
  // About somebody else, for an owner who drives: it has no page here.
  expect(pageOfNotice({ path: "/compliance/records/x", payload: {} })).toBeUndefined();
  expect(pageOfNotice({ path: "/drivers/y", payload: {} })).toBeUndefined();
  expect(pageOfNotice({ path: "/trips/x", payload: {} })).toBe("/trips/x");
  expect(pageOfNotice({ path: "/drivers/y/bonuses", payload: {} })).toBe("/pay/bonuses");
});

it("drops the one hooked last where two owners have the same number", () => {
  const two = [trailer("ours", "1234"), trailer("landstar", "1234")];
  const left = (id: string | null) => without(two, { trailer: id, unit: "1234" }).map((one) => one.id);
  expect(left(null)).toEqual(["ours"]);
  expect(left("ours")).toEqual(["landstar"]);
  expect(left("gone")).toEqual(["ours", "landstar"]);
});

it("sends the photos of a defect days later, unless they are there", async () => {
  const create = vi.fn(async () => ({}));
  const photos: What = { kind: "paper", type: "photo", label: "", note: null, defect: "d" };
  const old = entry(photos, { at: Date.now() - 2 * 86_400_000, tried: true });
  const has = (getDefect: () => Promise<unknown>, uploadedBy = "dale") =>
    ({
      me: { getDefect },
      documents: { create, get: async () => ({ uploadedBy, createdAt: new Date().toISOString() }) },
    }) as unknown as OllieClient;
  const page = [new ArrayBuffer(4)];
  const with1 = async () => ({ documentIds: ["x"] });
  expect(await send(has(with1), old, page)).toBe("done");
  expect(create).not.toHaveBeenCalled();
  expect(await send(has(with1, "office"), old, page)).toBe("done");
  const gone = () => Promise.reject(new OllieApiError("me.getDefect", 404, {}));
  expect(await send(has(gone), old, page)).toBe("done");
  expect(create).toHaveBeenCalledTimes(2);
});

const plan = (trailers: string[], more: object = {}) =>
  ({
    status: "dispatched",
    truck: { id: "t" },
    trailers: trailers.map((id) => ({ id, unitNumber: id.toUpperCase() })),
    ...more,
  }) as never;

it("says which of the trip's trailers isn't hooked, and which is there instead", () => {
  const lacks = (trailers: string[], entries: Entry[] = [], more = {}) =>
    missing(withWaiting(truckOf(), entries), plan(trailers, more), entries);
  expect(lacks(["a"])).toBeUndefined();
  expect(lacks([])).toBeUndefined();
  expect(lacks(["b"])).toEqual({
    on: [{ id: "b", unit: "B" }],
    off: [{ id: "a", unit: "53A" }],
    order: ["b"],
  });
  expect(lacks(["a", "b"])).toMatchObject({ on: [{ id: "b" }], off: [], order: ["a", "b"] });
  expect(lacks(["b"], [], { status: "assigned" })).toBeUndefined();
  expect(lacks(["b"], [], { truck: { id: "other" } })).toBeUndefined();
  // Dropped by the driver a moment ago: the trip still lists it.
  expect(lacks(["a"], [entry(drop("53A", "a"))])).toBeUndefined();
  expect(lacks(["b"], [entry(drop("53A", "a"), { problem: "No" })])).toBeDefined();
});

it("hooks the trip's trailers and drops the other in one request", async () => {
  const swap: What = {
    kind: "swap",
    truck: "t",
    on: [
      { id: "b", unit: "B" },
      { id: "c", unit: "C" },
    ],
    off: [{ id: "a", unit: "53A" }],
    order: ["b", "c"],
    facility: "yard",
  };
  expect(withWaiting(truckOf(), [entry(swap)]).trailers.map(({ id }) => id)).toEqual(["b", "c"]);
  const { client, hookTrailers } = office(truckOf());
  expect(await send(client, entry(swap))).toBe("done");
  expect(hookTrailers).toHaveBeenCalledExactlyOnceWith(
    { trailers: [{ trailerId: "b" }, { trailerId: "c" }], dropFacilityId: "yard" },
    { idempotencyKey: "k" },
  );
  const there = office(truckOf([trailer("b", "B"), trailer("c", "C")]));
  expect(await send(there.client, entry(swap))).toBe("done");
  expect(there.hookTrailers).not.toHaveBeenCalled();
});

it("keeps the trip's order, front to back", async () => {
  const swap: What = {
    kind: "swap",
    truck: "t",
    on: [{ id: "a", unit: "A" }],
    off: [],
    order: ["a", "b"],
    facility: null,
  };
  const { client, hookTrailers } = office(truckOf([trailer("own", "X"), trailer("b", "B")]));
  await send(client, entry(swap));
  expect(hookTrailers).toHaveBeenCalledWith(
    { trailers: ["a", "b", "own"].map((trailerId) => ({ trailerId })) },
    { idempotencyKey: "k" },
  );
});

it("shows the trip with what was dropped, though the trip can't be read again yet", async () => {
  const queries = new QueryClient();
  let now = truckOf();
  await queries.prefetchQuery({ queryKey: ["truck", "equipment"], queryFn: async () => now });
  const stop = new QueryObserver(queries, {
    queryKey: ["truck", "equipment"],
    queryFn: async () => now,
  }).subscribe(() => {});
  queries.setQueryData(["trips", "open"], [plan(["a"])]);
  const hookTrailers = async () => {
    now = truckOf([]);
  };
  const client = { me: { equipment: async () => now, hookTrailers } } as unknown as OllieClient;
  expect(await sendEntry(client, queries, entry(drop("53A", "a")))).toBe("done");
  expect(queries.getQueryData(["trips", "open"])).toMatchObject([{ trailers: [] }]);
  stop();
});
