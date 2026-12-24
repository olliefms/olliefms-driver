import { OllieApiError, type OllieClient } from "@olliefms/sdk";
import { QueryClient } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { forgetInspection, keepInspection, keptInspection } from "../src/inspect/draft.js";
import {
  answered,
  asked,
  begin,
  type Draft,
  type Form,
  isOther,
  isThere,
  newlyKnown,
  type Report,
  restOk,
  stillThere,
  toReport,
  toSign,
} from "../src/inspect/model.js";
import { createOutbox, type Entry, type What } from "../src/outbox.js";
import { sendEntry } from "../src/send.js";
import { HOUR } from "../src/time.js";
import type { Truck } from "../src/truck/model.js";

const NOW = Date.parse("2026-12-23T12:00:00Z");
const item = (key: string, category: string, required = true) => ({ key, label: key, category, required });
const form = {
  units: [
    {
      kind: "truck",
      id: "t",
      openDefects: [
        { id: "old", category: "electrical", description: "Marker light out", unsafe: false },
        { id: "flat", category: "tires", description: "Worn tire", unsafe: true },
      ],
    },
  ],
  items: {
    truck: [
      item("lights", "electrical"),
      item("tires", "tires"),
      item("wheels", "tires"),
      item("leaks", "engine", false),
      item("other", "other", false),
    ],
    trailer: [item("doors", "body")],
  },
  toReview: [{ id: "r1" }, { id: "r2" }],
  ask: { preTrip: true, postTrip: true },
  statements: { pre_trip: "pre", post_trip: "post", review: "review" },
} as unknown as Form;
const truck = (trailers = [{ id: "a" as string | null, unitNumber: "53A" }]) =>
  ({ truck: { id: "t", unitNumber: "12" }, trailers }) as unknown as Truck;
const started = () => begin(form, truck(), "pre_trip", NOW) as Draft;
const none = () => [];
const page = (size: number) => new ArrayBuffer(size);

it("lists the truck and the trailers the server knows, each with what was reported before", () => {
  const { units } = begin(
    form,
    truck([
      { id: "a", unitNumber: "53A" },
      { id: null, unitNumber: "77" },
    ]),
    "pre_trip",
  ) as Draft;
  expect(units.map(({ id, known }) => [id, known.length])).toEqual([
    ["t", 2],
    ["a", 0],
  ]);
  expect(isOther(started(), truck())).toBe(false);
  expect(isOther(started(), truck([]))).toBe(true);
});

it("says OK for what is left, and leaves what was found", () => {
  const { units, sheets } = started();
  const [unit] = units;
  if (!unit) throw new Error();
  const found = { ...(sheets.t as never as Draft["sheets"][string]), items: { tires: { result: "defect" } } };
  const { items } = restOk(unit, found as Draft["sheets"][string]);
  expect(Object.entries(items).map(([key, { result }]) => `${key} ${result}`)).toEqual([
    "tires defect",
    "lights ok",
    "wheels ok",
    "leaks ok",
  ]);
});

it("sends old and new defects with their photos, and names what is gone", () => {
  const draft = started();
  const [unit] = draft.units;
  if (!unit) throw new Error();
  let sheet = stillThere(unit, { items: {}, known: {} }, "old", true);
  // Lights are the only part it can be.
  expect(sheet.items.lights).toEqual({ result: "defect", same: "old", byItself: true });
  sheet = stillThere(unit, sheet, "flat", false);
  sheet.items.tires = { result: "defect", words: "Nail ", safe: false };
  sheet = restOk(unit, sheet);
  draft.sheets = { t: sheet, a: { items: { doors: { result: "ok" } }, known: {} } };
  draft.odometer = "412000";
  const pages = (_: string, key: string) =>
    key === "lights" ? [page(1)] : key === "tires" ? [page(2), page(3)] : [];
  const sent = toReport(draft, " Dale Hart ", pages, NOW);
  expect(sent.report).toMatchObject({
    kind: "pre_trip",
    truckId: "t",
    signedName: "Dale Hart",
    odometer: 412_000,
    notes: "Not there any more. Truck 12: Worn tire",
    truck: {
      defects: [
        { defectId: "old", itemKey: "lights" },
        { itemKey: "tires", description: "Nail", unsafe: true },
      ],
    },
    trailers: [{ trailerId: "a", items: [{ key: "doors", result: "ok" }] }],
  });
  expect(sent.photos).toEqual([
    { unit: "t", item: "lights", at: 0, from: 0, count: 1 },
    { unit: "t", item: "tires", at: 1, from: 1, count: 2 },
  ]);
  expect(sent.pages.map(({ byteLength }) => byteLength)).toEqual([1, 2, 3]);
});

it("leaves out what wasn't inspected, and lists a defect without a part once", () => {
  const draft = started();
  draft.sheets = {
    t: { items: {}, known: { flat: { there: true, safe: false } } },
    a: { off: true, items: {}, known: {} },
  };
  const { report } = toReport(draft, "Dale", none, NOW);
  expect(report.trailers).toBeUndefined();
  expect(report.truck?.defects).toEqual([{ defectId: "flat", unsafe: true }]);
});

it("asks by the shift and not by the date", () => {
  const signed = (kind: Report["kind"], hours: number, truckId = "t") => ({
    kind,
    truckId,
    inspectedAt: new Date(NOW - hours * HOUR).toISOString(),
  });
  const ask = (...all: ReturnType<typeof signed>[]) => asked(form, all, "t", NOW);
  expect(ask()).toBe("pre_trip");
  expect(ask(signed("pre_trip", 1, "other"))).toBe("pre_trip");
  expect(ask(signed("pre_trip", 1))).toBeUndefined();
  expect(ask(signed("pre_trip", 9))).toBe("post_trip");
  expect(ask(signed("pre_trip", 11), signed("post_trip", 1))).toBeUndefined();
  expect(ask(signed("pre_trip", 21), signed("post_trip", 10))).toBe("pre_trip");
  const never = { ...form, ask: { preTrip: false, postTrip: false } } as Form;
  expect(asked(never, [], "t", NOW)).toBeUndefined();
});

const entry = (what: What, more: Partial<Entry> = {}): Entry => ({
  id: "e",
  key: "k",
  owner: "dale",
  at: NOW,
  trip: "",
  tripNumber: "",
  stop: "",
  stopName: "",
  timezone: "",
  what,
  ...more,
});
const report = {
  submissionId: "s",
  kind: "pre_trip" as const,
  truckId: "t",
  inspectedAt: new Date(NOW).toISOString(),
  signedName: "Dale",
  truck: {
    items: [{ key: "tires", result: "defect" as const }],
    defects: [{ itemKey: "tires", description: "Nail", unsafe: false }],
  },
  trailers: [{ trailerId: "a", items: [] }],
};
const inspection: What = {
  kind: "inspection",
  report,
  words: "Pre-trip",
  units: { a: "53A" },
  photos: [{ unit: "t", item: "tires", at: 0, from: 0, count: 1 }],
  draft: started(),
};
const answer = (status: number, code: string, path: string) =>
  new OllieApiError("me.submitInspection", status, {
    type: `https://olliefms.org/problems/${code}`,
    title: "No",
    detail: "Not hooked",
    errors: [{ path, message: "Not hooked" }],
  });
const send = (me: object, one: Entry, pages: ArrayBuffer[] = [], create = vi.fn()) =>
  sendEntry(
    { me, documents: { create } } as unknown as OllieClient,
    new QueryClient(),
    one,
    async () => pages,
  );

it("sends the photos after the report, to the defects the server made, one at a time", async () => {
  const saved = { units: [{ unitId: "t", defects: [{ defectId: "d9", itemKey: "tires" }] }] };
  const done = await send({ submitInspection: async () => saved }, entry(inspection));
  expect(done).toEqual({
    next: { kind: "defectPhotos", words: "Pre-trip", photos: [{ defect: "d9", from: 0, count: 1 }] },
  });
  const create = vi.fn();
  const photos: What = {
    kind: "defectPhotos",
    words: "",
    photos: [
      { defect: "d9", from: 0, count: 1 },
      { defect: "d8", from: 1, count: 1 },
    ],
  };
  const pages = [page(1), page(2)];
  const next = await send({}, entry(photos), pages, create);
  expect(create).toHaveBeenCalledWith(
    { metadata: { type: "photo", links: [{ kind: "defect", id: "d9" }] }, pages: [pages[0]] },
    { idempotencyKey: "k" },
  );
  expect(next).toMatchObject({ next: { photos: [{ defect: "d8" }] } });
});

it("offers to send the report without a trailer that wasn't hooked", async () => {
  const refuses = async () => {
    throw answer(422, "link-unavailable", "trailers.0.trailerId");
  };
  const outcome = await send({ submitInspection: refuses }, entry(inspection));
  expect(outcome).toMatchObject({ refused: expect.stringContaining("Trailer 53A"), without: "a" });

  const rows = new Map<string, Entry>();
  const box = createOutbox({
    all: async () => [...rows.values()],
    put: async (one) => !!rows.set(one.id, one),
    pages: async () => undefined,
    remove: async (id) => rows.delete(id),
  });
  const seen: Entry[] = [];
  await box.open("dale", async (one) => {
    seen.push(one);
    return seen.length === 1 ? { refused: "No.", without: "a" } : "done";
  });
  const { id } = await box.add(entry(inspection));
  await vi.waitFor(() => expect(box.entries()[0]?.without).toBe("a"));
  await box.retry(id, true);
  await vi.waitFor(() => expect(box.entries()).toEqual([]));
  expect(seen[1]?.what).toMatchObject({ report: { submissionId: "s", truck: {} }, photos: [{ unit: "t" }] });
  expect(seen[1]).not.toHaveProperty("what.report.trailers");
});

it("asks for a signature until this driver knows what the report says now", () => {
  const at = (hours: number) => new Date(NOW + hours * HOUR).toISOString();
  const unit = (unitId: string, certified?: string, reviewed?: string, uncertified: string[] = []) => ({
    unitId,
    awaitsReview: true,
    defects: [{ defectId: "d", certification: certified ? { at: certified } : null }],
    reviews: reviewed ? [{ driverId: "dale", at: reviewed, uncertifiedDefectIds: uncertified }] : [],
  });
  const report = (...units: object[]) =>
    ({ id: "r", signature: { driverId: "kim", at: at(0) }, units }) as unknown as Report;
  const asks = (driver: string, one: Report, entries: Entry[] = []) =>
    toSign({ ...form, toReview: [one] } as Form, driver, entries).length > 0;
  expect(asks("dale", report(unit("t")))).toBe(true);
  expect(asks("dale", report(unit("t", undefined, at(1), ["d"])))).toBe(false);
  expect(asks("dale", report(unit("t", at(2), at(1), ["d"])))).toBe(true);
  // Signed after the repair, by a phone that hadn't heard of it.
  expect(asks("dale", report(unit("t", at(1), at(2), ["d"])))).toBe(true);
  // The other unit is behind somebody else's truck by now.
  expect(asks("dale", report(unit("t", undefined, at(1), ["d"]), unit("gone")))).toBe(false);
  // Whoever wrote it.
  expect(asks("kim", report(unit("t")))).toBe(false);
  expect(asks("kim", report(unit("t", at(2))))).toBe(true);
  const signed = { kind: "review", inspection: "r", words: "", signedName: "", reviewedAt: "", readAt: "" };
  expect(asks("dale", report(unit("t")), [entry(signed as What)])).toBe(false);
});

it("puts a defect under one part only, and takes back what followed from an answer", () => {
  const [unit] = started().units;
  if (!unit) throw new Error();
  const empty = { items: {}, known: {} };
  // Named under the brakes first, it doesn't mark the lights as well.
  let sheet = answered(empty, "tires", { result: "defect", same: "old" });
  sheet = stillThere(unit, sheet, "old", true);
  expect(sheet.items.lights).toBeUndefined();
  // "Still there" by mistake, then "Gone".
  sheet = stillThere(unit, stillThere(unit, empty, "old", true), "old", false);
  expect(sheet.items).toEqual({});
  // The part was OK after all: it stays so.
  sheet = answered(stillThere(unit, empty, "old", true), "lights", { result: "ok" });
  expect(stillThere(unit, sheet, "old", false).items).toEqual({ lights: { result: "ok" } });
  // Passed on the way to another choice, it is as gone as the driver said.
  sheet = answered(stillThere(unit, empty, "flat", false), "tires", { result: "defect", same: "flat" });
  expect(isThere(sheet, "flat")).toBe(true);
  expect(isThere(answered(sheet, "tires", { same: undefined }), "flat")).toBe(false);
});

it("doesn't call a part OK where a defect may be on it", () => {
  const [unit] = started().units;
  if (!unit) throw new Error();
  const { items } = restOk(unit, stillThere(unit, { items: {}, known: {} }, "flat", true));
  expect(Object.keys(items)).toEqual(["lights", "leaks"]);
});

it("says which defects were reported after the driver began", () => {
  const draft = started();
  const later = structuredClone(form);
  later.units[0]?.openDefects.push({ id: "hose", description: "Hose rubbing" } as never);
  expect(newlyKnown(draft, form)).toEqual([]);
  expect(newlyKnown(draft, later).map(({ unit, known }) => [unit.id, known[0]?.id])).toEqual([["t", "hose"]]);
});

it("keeps the word that a defect is gone, however long the notes are", () => {
  const draft = started();
  draft.notes = "x".repeat(1_000);
  for (const unit of draft.units) for (const one of unit.known) one.description = "\u{1f6de}".repeat(500);
  draft.sheets = { t: { items: {}, known: { old: { there: false }, flat: { there: false } } } };
  const { notes = "" } = toReport(draft, "Dale", none, NOW).report;
  expect(notes.match(/Not there any more/g)).toHaveLength(2);
  expect(notes.isWellFormed()).toBe(true);
});

it("brings back an inspection begun this shift, to the same person, until it is signed", () => {
  const draft = started();
  keepInspection("dale", draft, NOW);
  expect(keptInspection("dale", [], NOW + HOUR)).toEqual(draft);
  expect(keptInspection("kim", [], NOW + HOUR)).toBeUndefined();
  expect(keptInspection("dale", [], NOW + 13 * HOUR)).toBeUndefined();
  expect(keptInspection("dale", [entry(inspection)], NOW + HOUR)).toBeUndefined();
  // Another driver on the same phone begins and ends one without touching it.
  keepInspection("kim", draft, NOW);
  forgetInspection("kim");
  expect(keptInspection("kim", [], NOW + HOUR)).toBeUndefined();
  expect(keptInspection("dale", [], NOW + HOUR)).toEqual(draft);
  forgetInspection();
  expect(keptInspection("dale", [], NOW + HOUR)).toBeUndefined();
});
