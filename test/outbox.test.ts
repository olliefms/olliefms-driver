import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createOutbox, type Entry, type Outcome, type Shelf } from "../src/outbox.js";

function shelf(): Shelf & { rows: Map<string, Entry>; full: boolean } {
  const rows = new Map<string, Entry>();
  return {
    rows,
    full: false,
    all: async () => [...rows.values()].sort((a, b) => a.at - b.at),
    async put(entry) {
      if (this.full) return false;
      rows.set(entry.id, entry);
      return true;
    },
    remove: async (id) => rows.delete(id),
  };
}
const arrival = (stop: string) => ({
  trip: "t",
  tripNumber: "1",
  stop,
  stopName: stop,
  timezone: "America/Chicago",
  what: { kind: "time" as const, field: "actualArrival" as const, to: "2026-12-23T12:00:00Z", was: null },
});
const settle = () => vi.advanceTimersByTimeAsync(1);

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("sends in order, one at a time, and waits longer each time nothing answers", async () => {
  const kept = shelf();
  const box = createOutbox(kept);
  let answer: Outcome = "later";
  const sent: string[] = [];
  await box.open("dale", async ({ stop }) => {
    sent.push(stop);
    return answer;
  });
  await box.add(arrival("a"));
  await box.add(arrival("b"));
  await settle();
  expect(new Set(sent)).toEqual(new Set(["a"]));
  expect(box.entries().map(({ stop }) => stop)).toEqual(["a", "b"]);
  answer = "done";
  sent.length = 0;
  await vi.advanceTimersByTimeAsync(60_000);
  expect(sent).toEqual(["a", "b"]);
  expect(kept.rows.size).toBe(0);
});

it("keeps one person's entries for them, and sends them as nobody else", async () => {
  const kept = shelf();
  const box = createOutbox(kept);
  await box.open("dale", async () => "later");
  await box.add(arrival("a"));
  const other = vi.fn(async (): Promise<Outcome> => "done");
  await box.open("priya", other);
  await vi.advanceTimersByTimeAsync(120_000);
  expect(box.entries()).toEqual([]);
  expect(other).not.toHaveBeenCalled();
  const back = vi.fn(async (): Promise<Outcome> => "done");
  await box.open("dale", back);
  await settle();
  expect(back).toHaveBeenCalledOnce();
});

it("sets a refused one aside and goes on, and asks again under a new key", async () => {
  const box = createOutbox(shelf());
  const keys: string[] = [];
  let first = true;
  await box.open("dale", async ({ stop, key }) => {
    if (stop === "a") keys.push(key);
    const refuse = stop === "a" && first;
    if (refuse) first = false;
    return refuse ? { refused: "No." } : "done";
  });
  await box.add(arrival("a"));
  await box.add(arrival("b"));
  await settle();
  expect(box.entries()).toMatchObject([{ stop: "a", problem: "No." }]);
  await box.retry(box.entries()[0]?.id ?? "");
  await settle();
  expect(box.entries()).toEqual([]);
  expect(new Set(keys).size).toBe(2);
});

it("takes back at once what never left, and asks the server about what may have", async () => {
  const box = createOutbox(shelf());
  const sent: [string, boolean][] = [];
  let answer: Outcome = "later";
  await box.open("dale", async ({ stop, undone }) => {
    sent.push([stop, !!undone]);
    return answer;
  });
  const first = await box.add(arrival("a"));
  const second = await box.add(arrival("b"));
  await settle();
  expect(await box.takeBack(second.id)).toBe(true);
  expect(box.entries().map(({ stop }) => stop)).toEqual(["a"]);
  answer = "done";
  sent.length = 0;
  expect(await box.takeBack(first.id)).toBe(true);
  await settle();
  expect(sent).toEqual([["a", true]]);
  expect(box.entries()).toEqual([]);
  expect(await box.takeBack(first.id)).toBe(false);
});

it("goes back for one that was taken back while it was on its way", async () => {
  const box = createOutbox(shelf());
  const sent: boolean[] = [];
  let arrive = (_: Outcome) => {};
  await box.open("dale", ({ undone }) => {
    sent.push(!!undone);
    return undone ? Promise.resolve("done") : new Promise((resolve) => (arrive = resolve));
  });
  const made = await box.add(arrival("a"));
  await settle();
  expect(await box.takeBack(made.id)).toBe(true);
  arrive("done");
  await settle();
  expect(sent).toEqual([false, true]);
  expect(box.entries()).toEqual([]);
});

it("sends nothing without signal, so that a mistake can be taken back", async () => {
  vi.stubGlobal("navigator", { onLine: false });
  const box = createOutbox(shelf());
  const how = vi.fn(async (): Promise<Outcome> => "done");
  await box.open("dale", how);
  const made = await box.add(arrival("a"));
  await vi.advanceTimersByTimeAsync(120_000);
  expect(await box.takeBack(made.id)).toBe(true);
  vi.stubGlobal("navigator", { onLine: true });
  await box.flush();
  expect(how).not.toHaveBeenCalled();
});

it("keeps what it could not write down while the outbox is closed", async () => {
  const kept = shelf();
  kept.full = true;
  const box = createOutbox(kept);
  await box.open("dale", async () => "later");
  await box.add(arrival("a"));
  await box.open(null);
  await box.open("priya", async () => "done");
  expect(box.entries()).toEqual([]);
  await box.open("dale", async () => "later");
  expect(box.entries()).toHaveLength(1);
});

it("still sends, and says so, when the browser can't write it down", async () => {
  const kept = shelf();
  kept.full = true;
  const box = createOutbox(kept);
  let answer: Outcome = "later";
  await box.open("dale", async () => answer);
  await box.add(arrival("a"));
  await settle();
  expect(box.loose()).toBe(true);
  answer = "done";
  await vi.advanceTimersByTimeAsync(10_000);
  expect(box.entries()).toEqual([]);
  expect(box.loose()).toBe(false);
});
