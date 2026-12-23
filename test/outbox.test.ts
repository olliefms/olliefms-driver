import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createOutbox, type Entry, type Outcome, type Pages, type Shelf } from "../src/outbox.js";

function shelf(): Shelf & { rows: Map<string, Entry>; full: boolean } {
  const rows = new Map<string, Entry>();
  const photos = new Map<string, Pages>();
  return {
    rows,
    full: false,
    all: async () => [...rows.values()].sort((a, b) => a.at - b.at),
    pages: async (id) => photos.get(id),
    async put(entry, pages) {
      if (this.full) return false;
      rows.set(entry.id, entry);
      if (pages) photos.set(entry.id, pages);
      return true;
    },
    async remove(id) {
      photos.delete(id);
      return rows.delete(id);
    },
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

const pod = {
  ...arrival("a"),
  what: { kind: "paper" as const, type: "pod" as const, label: "POD", note: null },
};
const photo = [new ArrayBuffer(3)];

it("holds up no arrival for a slow upload", async () => {
  const box = createOutbox(shelf());
  const sent: string[] = [];
  await box.open("dale", ({ what }) => {
    sent.push(what.kind);
    return what.kind === "paper" ? new Promise(() => {}) : Promise.resolve("done");
  });
  await box.add(pod, photo);
  await settle();
  await box.add(arrival("a"));
  await settle();
  expect(sent).toEqual(["paper", "time"]);
  expect(box.entries().map(({ what }) => what.kind)).toEqual(["paper"]);
});

it("goes on from where a half done one was, under a new key, and forgets the photos at the end", async () => {
  const kept = shelf();
  const box = createOutbox(kept);
  const seen: [boolean | undefined, number | undefined, string][] = [];
  await box.open("dale", async ({ what, key }, pages) => {
    if (what.kind !== "paper") return "done";
    seen.push([what.uploaded, (await pages())?.length, key]);
    return what.uploaded ? "done" : { next: { ...what, uploaded: true } };
  });
  const { id } = await box.add(pod, photo);
  await settle();
  expect(seen.map(([uploaded, pages]) => [uploaded, pages])).toEqual([
    [undefined, 1],
    [true, 1],
  ]);
  expect(seen[0]?.[2]).not.toBe(seen[1]?.[2]);
  expect(await kept.pages(id)).toBeUndefined();
  expect(box.entries()).toEqual([]);
});

it("sends photos the browser had no room for", async () => {
  const kept = shelf();
  kept.full = true;
  const box = createOutbox(kept);
  const how = vi.fn(async (_: Entry, pages: () => Promise<Pages | undefined>): Promise<Outcome> => {
    expect(await pages()).toEqual(photo);
    return "done";
  });
  await box.open("dale", how);
  await box.add(pod, photo);
  await settle();
  expect(how).toHaveBeenCalledOnce();
  expect(box.entries()).toEqual([]);
});

it("goes on when the phone fills up half way, and asks for nothing twice", async () => {
  const kept = shelf();
  const box = createOutbox(kept);
  const steps: string[] = [];
  await box.open("dale", async ({ what }) => {
    steps.push(what.kind === "paper" && what.uploaded ? "last" : "first");
    if (steps.length > 5) throw new Error("around and around");
    kept.full = true;
    return what.kind === "paper" && !what.uploaded
      ? { next: { ...what, uploaded: true } }
      : { refused: "No." };
  });
  await box.add(pod, photo);
  await settle();
  expect(steps).toEqual(["first", "last"]);
  expect(box.entries()).toMatchObject([{ problem: "No." }]);
  // Once there is room it is written down, without having to go anywhere.
  kept.full = false;
  const safe = box.safe(box.entries()[0]?.id ?? "");
  await box.flush();
  await safe;
  expect([...kept.rows.values()]).toMatchObject([{ problem: "No." }]);
});

it("does not send again what is done but won't come off the shelf", async () => {
  const kept = shelf();
  kept.remove = async () => false;
  const box = createOutbox(kept);
  const how = vi.fn(async (): Promise<Outcome> => "done");
  await box.open("dale", how);
  await box.add(arrival("a"));
  await settle();
  await box.flush();
  expect(how).toHaveBeenCalledOnce();
  expect(box.entries()).toEqual([]);
});

it("still shows what waits when the browser's database doesn't answer", async () => {
  const kept = shelf();
  const box = createOutbox(kept);
  await box.open("dale", async () => "later");
  await box.add(arrival("a"));
  await settle();
  kept.all = async () => undefined;
  await box.flush();
  expect(box.entries()).toHaveLength(1);
});

it("tries the next paper when one can't go", async () => {
  const box = createOutbox(shelf());
  const sent: string[] = [];
  await box.open("dale", async ({ stop }) => {
    sent.push(stop);
    return stop === "a" ? "later" : "done";
  });
  await box.add(pod, photo);
  await box.add({ ...pod, stop: "b" }, photo);
  await settle();
  expect(sent).toContain("b");
  expect(box.entries().map(({ stop }) => stop)).toEqual(["a"]);
});

it("clears one person's entries, also when they can't be shown, and leaves the next one's", async () => {
  const kept = shelf();
  const box = createOutbox(kept);
  for (const who of ["dale", "priya"]) {
    await box.open(who, async () => "later");
    await box.add(pod, photo);
  }
  await box.open(null);
  expect(await box.count("dale")).toBe(1);
  await box.clear("dale");
  expect([...kept.rows.values()].map(({ owner }) => owner)).toEqual(["priya"]);
});

it("asks again only for one that was refused", async () => {
  const box = createOutbox(shelf());
  await box.open("dale", async () => "later");
  const { id, key } = await box.add(arrival("a"));
  await settle();
  await box.retry(id);
  expect(box.entries()[0]).toMatchObject({ key, tried: true });
});

it("sends what is said about a place in the order it was said, and past an upload that hangs", async () => {
  const box = createOutbox(shelf());
  const said: string[] = [];
  let signal = false;
  await box.open("dale", async ({ what }) => {
    if (what.kind === "paper") return new Promise(() => {});
    if (what.kind !== "vote") return "done";
    if (!signal) return "later";
    said.push(what.verdict);
    return "done";
  });
  await box.add(pod, photo);
  const vote = (verdict: "confirm" | "outdated") => ({
    ...arrival("a"),
    what: { kind: "vote" as const, tip: "x", verdict, words: "Scale: Yes" },
  });
  await box.add(vote("confirm"));
  await settle();
  await box.add(vote("outdated"));
  await settle();
  signal = true;
  await vi.advanceTimersByTimeAsync(20_000);
  expect(said).toEqual(["confirm", "outdated"]);
});

it("drops only what the server certainly doesn't have", async () => {
  const box = createOutbox(shelf());
  let answer: Outcome = "later";
  await box.open("dale", async () => answer);
  vi.stubGlobal("navigator", { onLine: false });
  const waits = await box.add(arrival("a"));
  await settle();
  expect(await box.unsend(waits.id)).toBe(true);
  vi.stubGlobal("navigator", { onLine: true });
  const lost = await box.add(arrival("a"));
  await settle();
  expect(await box.unsend(lost.id)).toBe(false);
  answer = { refused: "No." };
  await box.flush();
  expect(await box.unsend(lost.id)).toBe(true);
  expect(box.entries()).toEqual([]);
});

it("doesn't show what it read before a change once that is made", async () => {
  const kept = shelf();
  const box = createOutbox(kept);
  await box.open("dale", async () => "later");
  const { id } = await box.add(arrival("a"));
  await settle();
  const all = kept.all;
  let answer = () => {};
  kept.all = async () => {
    kept.all = all;
    const old = await all();
    await new Promise<void>((resolve) => {
      answer = resolve;
    });
    return old;
  };
  const reading = box.open("dale", async () => "later");
  await box.clear("dale");
  answer();
  await reading;
  expect(box.entries().some((entry) => entry.id === id)).toBe(false);
});
