import { OllieApiError, type OllieClient } from "@olliefms/sdk";
import { QueryClient } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { keepInspection, keptInspection } from "../src/inspect/draft.js";
import {
  asked,
  begin,
  type Draft,
  type Form,
  isOther,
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
    "lights ok",
    "tires defect",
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
  expect(sheet.items.lights).toEqual({ result: "defect", same: "old" });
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
    { unit: "t", at: 0, from: 0, count: 1 },
    { unit: "t", at: 1, from: 1, count: 2 },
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
  photos: [{ unit: "t", at: 0, from: 0, count: 1 }],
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
  const report = (certified?: string, reviewed?: string) =>
    ({
      id: "r",
      signature: { driverId: "kim", at: at(0) },
      units: [
        {
          awaitsReview: true,
          defects: [{ certification: certified ? { at: certified } : null }],
          reviews: reviewed ? [{ driverId: "dale", at: reviewed }] : [],
        },
      ],
    }) as unknown as Report;
  const asks = (driver: string, one: Report, entries: Entry[] = []) =>
    toSign({ ...form, toReview: [one] } as Form, driver, entries).length > 0;
  expect(asks("dale", report())).toBe(true);
  expect(asks("dale", report(undefined, at(1)))).toBe(false);
  expect(asks("dale", report(at(2), at(1)))).toBe(true);
  // Whoever wrote it.
  expect(asks("kim", report())).toBe(false);
  expect(asks("kim", report(at(2)))).toBe(true);
  const signed = { kind: "review", inspection: "r", words: "", signedName: "", reviewedAt: "", readAt: "" };
  expect(asks("dale", report(), [entry(signed as What)])).toBe(false);
});

it("brings back an inspection begun this shift, to the same person", () => {
  const draft = started();
  keepInspection("dale", draft);
  expect(keptInspection("dale", NOW + HOUR)).toEqual(draft);
  expect(keptInspection("kim", NOW + HOUR)).toBeUndefined();
  expect(keptInspection("dale", NOW + 13 * HOUR)).toBeUndefined();
});
