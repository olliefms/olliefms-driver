import { beforeEach, expect, it, vi } from "vitest";
import { noted } from "../src/noted.js";
import type { Entry, Shelf } from "../src/outbox.js";

const entry = (id: string, at = 1, more: Partial<Entry> = {}): Entry => ({
  id,
  key: `key-${id}`,
  owner: "dale",
  at,
  trip: "t",
  tripNumber: "1",
  stop: "s",
  stopName: "S",
  timezone: "UTC",
  what: { kind: "time", field: "actualArrival", to: null, was: null },
  ...more,
});

/** A database whose writes end when they are let, as on a slow phone. Those never let are lost with the app. */
function slow(rows = new Map<string, Entry>()) {
  const waiting: (() => void)[] = [];
  const later = (act: () => void) =>
    new Promise<boolean>((resolve) => {
      waiting.push(() => {
        act();
        resolve(true);
      });
    });
  const shelf: Shelf = {
    all: async () => [...rows.values()],
    pages: async () => undefined,
    put: (one) => later(() => rows.set(one.id, one)),
    remove: (id) => later(() => rows.delete(id)),
  };
  const finish = async () => {
    for (const act of waiting.splice(0)) act();
    await vi.waitFor(() => {});
  };
  return { rows, shelf, finish };
}
const ids = async (shelf: Shelf) => (await shelf.all())?.map(({ id }) => id);

beforeEach(() => localStorage.clear());

it("has an entry again whose write the app was closed on", async () => {
  const db = slow();
  void noted(db.shelf).put(entry("b", 2));
  void noted(db.shelf).put(entry("a", 1));
  expect(await ids(noted(slow().shelf))).toEqual(["a", "b"]);
});

it("doesn't bring back one taken off the moment before, and takes it off the shelf then", async () => {
  const rows = new Map([["a", entry("a")]]);
  void noted(slow(rows).shelf).remove("a");
  const next = slow(rows);
  const again = noted(next.shelf);
  expect(await ids(again)).toEqual([]);
  expect(rows.size).toBe(1);
  await next.finish();
  expect(rows.size).toBe(0);
  expect(localStorage).toHaveLength(0);
});

it("keeps the note of a newer change when only the older one was written", async () => {
  const db = slow();
  const older = noted(db.shelf).put(entry("a"));
  const other = slow(db.rows); // whose write never ends
  void noted(other.shelf).put(entry("a", 1, { undone: true }));
  await db.finish();
  await older;
  expect(db.rows.get("a")?.undone).toBeUndefined();
  const next = slow(db.rows);
  const again = noted(next.shelf);
  expect((await again.all())?.[0]?.undone).toBe(true);
  void again.remove("a");
  await next.finish();
  expect(await ids(again)).toEqual([]);
  expect(localStorage).toHaveLength(0);
});

it("notes no entry whose photos aren't written yet", async () => {
  void noted(slow().shelf).put(entry("a"), [new ArrayBuffer(1)]);
  expect(await ids(noted(slow().shelf))).toEqual([]);
});

it("finds an entry written down while the shelf was being read", async () => {
  const db = slow();
  let read = 0;
  const shelf: Shelf = noted({
    ...db.shelf,
    async all() {
      const found = [...db.rows.values()];
      if (!read++) await db.finish(); // the write ends, and its note goes, after this read
      return found;
    },
  });
  void shelf.put(entry("a"));
  expect(await ids(shelf)).toEqual(["a"]);
});

it("trusts no older note when there is no room for a new one", async () => {
  const db = slow();
  const shelf = noted(db.shelf);
  void shelf.put(entry("a"));
  const full = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("full", "QuotaExceededError");
  });
  void shelf.put(entry("a", 1, { tried: true }));
  full.mockRestore();
  await db.finish();
  expect((await shelf.all())?.[0]?.tried).toBe(true);
});
