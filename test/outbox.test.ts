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

it("takes back only what the server can't have", async () => {
  const box = createOutbox(shelf());
  await box.open("dale", async () => "later");
  const first = await box.add(arrival("a"));
  const second = await box.add(arrival("b"));
  await settle();
  expect(await box.takeBack(first.id)).toBe(false);
  expect(await box.takeBack(second.id)).toBe(true);
  expect(box.entries().map(({ stop }) => stop)).toEqual(["a"]);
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
