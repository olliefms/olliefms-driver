import type { Body } from "@olliefms/sdk";
import { closedNow, onClosed, writesNow } from "./closed.js";
import { store } from "./db.js";
import type { Draft, PhotosOf, Submission } from "./inspect/model.js";
import { withoutTrailer } from "./inspect/send.js";
import { noted } from "./noted.js";

// What the driver entered and the server doesn't have yet. An entry is written to the browser's database
// before anything else, so closing the app or losing signal loses nothing. Times go in the order they were
// made: a departure means nothing before its arrival. Papers go beside them, so that a slow upload holds up no
// arrival, and so does what is said about a place.

export type TimeField = "actualArrival" | "actualDeparture";

export type What =
  | { kind: "time"; field: TimeField; to: string | null; was: string | null }
  | {
      kind: "delay";
      reason:
        | "traffic"
        | "weather"
        | "breakdown"
        | "shipper_receiver"
        | "driver"
        | "hours_of_service"
        | "other";
      eta: string | null;
      notes: string | null;
    }
  /** Something the next driver should know about the place. */
  | { kind: "tip"; topic: TipTopic; answer: TipAnswer | null; text: string | null }
  /** What the driver says of somebody's tip. `words` are that tip's. */
  | { kind: "vote"; tip: string; verdict: "confirm" | "outdated"; words: string }
  /** What was done to the truck's trailers, not what they then were: the office may have changed them too. */
  | { kind: "hook"; truck: string; unit: string; type: string | null; trailer: Named }
  /** `named` hooks it again. */
  | {
      kind: "drop";
      truck: string;
      unit: string;
      type: string | null;
      trailer: string | null;
      named: Named;
      facility: string | null;
    }
  /** The trip's trailers hooked, and others dropped for them, at once. `order` is the trip's, front to back. */
  | { kind: "swap"; truck: string; on: Known[]; off: Known[]; order: string[]; facility: string | null }
  | {
      kind: "defect";
      on: DefectOn;
      unit: string;
      category: DefectCategory;
      description: string;
      unsafe: boolean;
    }
  /** The driver has seen a defect somebody reported. */
  | { kind: "seen"; defect: string; words: string }
  /** A signed inspection report. `units` are the numbers of its trailers by id, `draft` what it was made from. */
  | {
      kind: "inspection";
      report: Submission;
      words: string;
      units: Record<string, string>;
      photos: PhotosOf[];
      draft: Draft;
    }
  /** What is left of it once the server has it: photos, by the defect they show. */
  | { kind: "defectPhotos"; words: string; photos: { defect: string; from: number; count: number }[] }
  /** The driver signed that they read somebody's report. */
  | {
      kind: "review";
      inspection: string;
      words: string;
      signedName: string;
      reviewedAt: string;
      readAt: string;
    }
  /** "Got it": the driver knows of a trip's changes, up to the version shown. */
  | { kind: "got"; version: number }
  /** What is left on the driver's log, for planning. */
  | {
      kind: "hours";
      hours: Body<"hos.hours.create"> & { asOf: string };
      /** Whether the driver was off duty in the past, so these are not what is left now. */
      answer?: true;
    }
  | Paper;

/** A trailer the server knows. */
export interface Known {
  id: string;
  unit: string;
}
/** How the server is told which trailer. */
export type Named = Body<"me.hookTrailers">["trailers"][number];
type NewDefect = Body<"me.reportDefect">;
export type DefectCategory = NewDefect["category"];
export type DefectOn = { truckId: string } | { trailerId: string };

type NewTip = Body<"trips.leaveTip">;
export type TipTopic = NewTip["topic"];
export type TipAnswer = NonNullable<NewTip["answer"]>;

const ofTrip = ({ kind }: What): boolean => kind === "time" || kind === "delay";
const ofPlace = ({ kind }: What): boolean => kind === "tip" || kind === "vote";
/** An inspection too: a trailer has to be hooked before its report comes. */
const ofTruck = ({ kind }: What): boolean =>
  ["hook", "drop", "swap", "defect", "seen", "inspection", "review"].includes(kind);
const ofPapers = ({ kind }: What): boolean => kind === "paper" || kind === "defectPhotos";
/** Nothing else hangs on it, so it can be dropped by itself. */
export const byItself = (what: What): boolean => !ofTrip(what);

/** Photos of a paper, kept apart from the entry. */
export interface Paper {
  kind: "paper";
  type: PaperType;
  /** What the driver called it: "POD" */
  label: string;
  note: string | null;
  receipt?: Receipt;
  /** The receipt the pages belong to, once the server has it. It takes no paper that belongs to nothing. */
  expense?: string;
  /** The defect they show, once the server has it. */
  defect?: string;
  /** It has the pages, or there are none. */
  uploaded?: boolean;
  /** The office turned that receipt down, and it goes back to them, perhaps with another amount. */
  again?: { amount: number | null };
}
export type PaperType =
  | "pod"
  | "bol"
  | "lumper_receipt"
  | "fuel_receipt"
  | "scale_ticket"
  | "toll_receipt"
  | "parking_receipt"
  | "receipt"
  | "photo"
  | "other";
export interface Receipt {
  category:
    | "fuel"
    | "toll"
    | "scale"
    | "lumper"
    | "parking"
    | "repair"
    | "parts"
    | "supplies"
    | "wash"
    | "other";
  amount: number;
  paidBy: "driver" | "company";
  vendor: string | null;
  /** The day on it, where that isn't the day it was entered. */
  on: string | null;
  gallons: number | null;
  fuel: "diesel" | "def" | "reefer" | null;
  state: string | null;
}
export type Pages = ArrayBuffer[];

export interface Entry {
  id: string;
  /** Makes the server take it once, however often it has to be sent. */
  key: string;
  /** The person who made it. It is never sent as anybody else. */
  owner: string;
  at: number;
  trip: string;
  tripNumber: string;
  stop: string;
  stopName: string;
  timezone: string;
  what: What;
  /** It was on its way at least once, so the server may have it. */
  tried?: boolean;
  /** The driver took it back after it may have left. Sending it now means making sure the server hasn't got it. */
  undone?: boolean;
  /** Why the server, or the app, won't take it as it is. It then waits for the driver. */
  problem?: string;
  /** The time the server had instead, where that is the problem. */
  saw?: string | null;
  /** The trailer that is the problem, where the report can go without it. */
  without?: string;
}

/** What became of sending one: done, turned down with a reason, half done, or to be tried again later. */
export type Outcome =
  "done" | "later" | { refused: string; saw?: string | null; without?: string } | { next: What };
export type Send = (entry: Entry, pages: () => Promise<Pages | undefined>) => Promise<Outcome>;

export interface Shelf {
  /** Everybody's. Undefined when the browser can't say, which is not the same as none. */
  all(): Promise<Entry[] | undefined>;
  /** Those it may not have written yet, known at once and also where it can't say. */
  noted?(): Entry[];
  /** False when it could not be written down. Pages are given once, with the new entry. */
  put(entry: Entry, pages?: Pages): Promise<boolean>;
  /** Throws when the browser can't say. */
  pages(id: string): Promise<Pages | undefined>;
  /** False when it is still there. */
  remove(id: string): Promise<boolean>;
}

export const browserShelf: Shelf = noted({
  all: async () =>
    (await store<Entry[]>("outbox", "readonly", (rows) => rows.getAll()))?.result.sort((a, b) => a.at - b.at),
  put: async (entry, pages) =>
    !!(await store(["outbox", "pages"], "readwrite", (rows, others) => {
      if (pages) others.put(pages, entry.id);
      return rows.put(entry);
    })),
  async pages(id) {
    const found = await store<Pages | undefined>("pages", "readonly", (rows) => rows.get(id));
    if (!found) throw new Error("The photos can't be read now");
    return found.result;
  },
  remove: async (id) =>
    !!(await store(["outbox", "pages"], "readwrite", (rows, others) => {
      others.delete(id);
      return rows.delete(id);
    })),
});

const LOCK = "olliefms-driver.outbox";
interface Lane {
  lock: string;
  takes(entry: Entry): boolean;
  /** One that can't go now holds up those after it. */
  ordered: boolean;
  running: boolean;
  again: boolean;
  failures: number;
  timer: ReturnType<typeof setTimeout> | undefined;
}
const lane = (lock: string, takes: Lane["takes"], ordered = true): Lane => ({
  lock,
  takes,
  ordered,
  running: false,
  again: false,
  failures: 0,
  timer: undefined,
});
const WAITS = [5_000, 10_000, 20_000, 40_000, 60_000];

export function createOutbox(shelf: Shelf = browserShelf) {
  let owner: string | null = null;
  let send: Send | undefined;
  let entries: Entry[] = [];
  const lanes = [
    lane(LOCK, ({ what }) => ofTrip(what)),
    // In order too: of two answers to the same question, the server keeps the one it hears last.
    lane(`${LOCK}.tips`, ({ what }) => ofPlace(what)),
    lane(`${LOCK}.truck`, ({ what }) => ofTruck(what)),
    lane(`${LOCK}.hours`, ({ what }) => what.kind === "hours"),
    lane(`${LOCK}.got`, ({ what }) => what.kind === "got", false),
    lane(`${LOCK}.papers`, ({ what }) => ofPapers(what), false),
  ];
  /** Written nowhere but here, because the browser has no room or no database. Whoever's they are, they stay. */
  const loose = new Map<string, Entry>();
  const loosePages = new Map<string, Pages>();
  /** Those of them that are lost if the app closes now: with photos, or that the browser couldn't write. */
  const unwritten = new Set<string>();
  /** Done with, though the browser couldn't take them off its shelf. */
  const gone = new Set<string>();
  const safe = new Map<string, () => void>();
  const listeners = new Set<() => void>();
  const channel = globalThis.BroadcastChannel ? new BroadcastChannel("olliefms-driver.outbox") : undefined;

  const show = (next: Entry[]) => {
    entries = next;
    for (const listener of listeners) listener();
  };
  const tellOthers = () => channel?.postMessage("changed");
  const everything = async (): Promise<Entry[]> => {
    const all = await shelf.all();
    if (all) return all;
    // A phone just back from sleep may not answer. What was there still is.
    return [...new Map([...entries, ...(shelf.noted?.() ?? [])].map((entry) => [entry.id, entry])).values()];
  };
  /** Goes up with every change to an entry, when it is made and when it is written. */
  let changes = 0;
  const read = async () => {
    const mine = owner;
    if (!mine) return show([]);
    let all: Entry[];
    let seen: number;
    do {
      seen = changes;
      all = await everything();
      if (owner !== mine) return;
      // What was read before a change must not be shown after it.
    } while (seen !== changes);
    const rows = new Map(all.map((entry) => [entry.id, entry]));
    // What could not be written is newer than what was.
    for (const [id, entry] of loose) rows.set(id, entry);
    show(
      [...rows.values()]
        .filter(({ id, owner }) => owner === mine && !gone.has(id))
        .sort((a, b) => a.at - b.at),
    );
  };
  const settled = (id: string) => {
    loose.delete(id);
    loosePages.delete(id);
    unwritten.delete(id);
    safe.get(id)?.();
    safe.delete(id);
  };
  const put = async (entry: Entry) => {
    // Pages that found no room before go along each time, until there is some.
    if (await shelf.put(entry, loosePages.get(entry.id))) return settled(entry.id);
    loose.set(entry.id, entry);
    unwritten.add(entry.id);
  };
  /** An entry as it is now, which another tab may have changed or sent. */
  const current = async (id: string) =>
    gone.has(id) ? undefined : (loose.get(id) ?? (await everything()).find((entry) => entry.id === id));
  const change = async (id: string, part: Partial<Entry>) => {
    const found = await current(id);
    if (!found) return undefined;
    const next = { ...found, ...part };
    changes++;
    show(entries.map((entry) => (entry.id === id ? next : entry)));
    await put(next);
    changes++;
    tellOthers();
    return next;
  };
  const drop = async (id: string) => {
    gone.add(id);
    settled(id);
    changes++;
    show(entries.filter((entry) => entry.id !== id));
    if (await shelf.remove(id)) gone.delete(id);
    changes++;
    // Another tab may have it, where the browser couldn't write it down.
    channel?.postMessage({ gone: id });
  };

  const run = async (one: Lane) => {
    /** Papers don't depend on each other: one that can't go now holds up none of the others. */
    const later = new Set<string>();
    for (;;) {
      await read();
      // With no signal nothing leaves, so nothing counts as tried. The browser says when it is back.
      // Nor while the company's account is closed.
      if (globalThis.navigator?.onLine === false || closedNow()) return true;
      const first = entries.find((entry) => !entry.problem && one.takes(entry) && !later.has(entry.id));
      if (!first || !send || !owner) return later.size === 0;
      const mine = owner;
      const how = send;
      // Marked before it leaves: from here on the server may have it, whatever comes back.
      const next = first.tried ? await current(first.id) : await change(first.id, { tried: true });
      // Somebody else signed in meanwhile.
      if (owner !== mine) return true;
      if (!next) continue;
      if (next.undone && !first.tried) {
        await drop(next.id);
        continue;
      }
      const before = writesNow();
      // Marked for later tries. In this one nothing has gone before it, however long it has waited.
      const outcome = await how(
        { ...next, tried: first.tried },
        async () => loosePages.get(next.id) ?? shelf.pages(next.id),
      );
      if (owner !== mine) return true;
      if (outcome === "later") {
        // Turned away at the door, so the server can't have it. It may stay closed for longer than the server
        // remembers what it was sent, and this must not be taken then for one that may have got through.
        if (!first.tried && closedNow() && writesNow() === before) await change(next.id, { tried: false });
        if (one.ordered) return false;
        later.add(next.id);
        continue;
      }
      if (typeof outcome === "object" && "next" in outcome) {
        await change(next.id, { what: outcome.next, key: crypto.randomUUID(), tried: false });
        // What is left of it may go another way: the photos of a defect are a paper.
        if (!one.takes({ ...next, what: outcome.next })) void flush();
        continue;
      }
      const undoneSince = !next.undone && (await current(next.id))?.undone;
      if (outcome === "done") {
        // It got there, and was taken back while it did: around again, to clear it.
        if (!undoneSince) await drop(next.id);
      } else if (undoneSince) await drop(next.id);
      else await change(next.id, { problem: outcome.refused, saw: outcome.saw, without: outcome.without });
    }
  };

  const flushLane = async (one: Lane) => {
    if (one.running) {
      one.again = true;
      return;
    }
    one.running = true;
    clearTimeout(one.timer);
    one.timer = undefined;
    try {
      do {
        one.again = false;
        // One tab sends at a time, and reads first what another has sent.
        const sent = navigator.locks
          ? await navigator.locks.request(one.lock, () => run(one))
          : await run(one);
        if (sent) one.failures = 0;
        else {
          one.timer = setTimeout(() => void flushLane(one), WAITS[Math.min(one.failures, WAITS.length - 1)]);
          one.failures += 1;
        }
      } while (one.again && one.timer === undefined);
    } finally {
      one.running = false;
    }
  };
  const flush = async () => {
    // There may be room by now.
    for (const id of [...unwritten]) {
      const entry = loose.get(id);
      if (entry) await put(entry);
    }
    if (owner && send) await Promise.all(lanes.map(flushLane));
  };

  channel?.addEventListener("message", ({ data }) => {
    if (data?.gone && loose.has(data.gone)) {
      gone.add(data.gone);
      settled(data.gone);
    }
    void read();
  });
  globalThis.addEventListener?.("online", () => void flush());
  onClosed(() => void flush());
  globalThis.document?.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void flush();
  });

  return {
    entries: () => entries,
    /** Some entries would be lost if the app closed now. */
    loose: () => unwritten.size > 0,
    pages: async (id: string) => loosePages.get(id) ?? shelf.pages(id),
    /** Waits until an entry is written down, or done with. */
    safe: (id: string): Promise<void> =>
      loose.has(id) ? new Promise((resolve) => safe.set(id, resolve)) : Promise.resolve(),
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /** Whose entries to show and send, and how. Null when nobody is signed in: theirs stay for their return. */
    async open(who: string | null, how?: Send) {
      owner = who;
      send = how;
      for (const one of lanes) {
        clearTimeout(one.timer);
        one.timer = undefined;
        one.failures = 0;
      }
      await read();
      void flush();
    },
    async add(entry: Omit<Entry, "id" | "key" | "owner" | "at">, pages?: Pages): Promise<Entry> {
      if (!owner) throw new Error("Nobody is signed in");
      const made: Entry = {
        ...entry,
        id: crypto.randomUUID(),
        key: crypto.randomUUID(),
        owner,
        // Two in the same moment keep their order.
        at: Math.max(Date.now(), (entries.at(-1)?.at ?? 0) + 1),
      };
      loose.set(made.id, made);
      if (pages?.length) {
        loosePages.set(made.id, pages);
        unwritten.add(made.id);
      }
      changes++;
      show([...entries, made]);
      await put(made);
      changes++;
      if (pages?.length) show([...entries]); // it is safe now
      tellOthers();
      void flush();
      return made;
    },
    /**
     * Takes one back: at once if it never left, else as soon as the server can be asked. False when it is
     * already sent, and only another entry can undo it.
     */
    async takeBack(id: string): Promise<boolean> {
      const found = await current(id);
      const mine = lanes.find(({ takes }) => found && takes(found));
      if (!mine) return false;
      const act = async (nobodySends: boolean) => {
        const found = await current(id);
        if (!found) return false;
        if (found.problem || (nobodySends && !found.tried)) {
          await drop(id);
          return true;
        }
        if (byItself(found.what) && nobodySends) {
          await drop(id);
          return true;
        }
        if (found.what.kind !== "time") return false;
        await change(id, { undone: true, key: crypto.randomUUID() });
        void flush();
        return true;
      };
      return navigator.locks
        ? navigator.locks.request(mine.lock, { ifAvailable: true }, (lock) => act(!!lock))
        : act(!mine.running);
    },
    /** Drops one that the server certainly doesn't have. False when it may have it, and it stays. */
    async unsend(id: string): Promise<boolean> {
      const found = await current(id);
      const mine = lanes.find(({ takes }) => found && takes(found));
      if (!mine) return false;
      const act = async (nobodySends: boolean) => {
        const found = await current(id);
        if (!nobodySends || !found || (found.tried && !found.problem)) return false;
        await drop(id);
        return true;
      };
      return navigator.locks
        ? navigator.locks.request(mine.lock, { ifAvailable: true }, (lock) => act(!!lock))
        : act(!mine.running);
    },
    /**
     * Asks for a refused one again: the driver has seen why, and means it. The server remembers its answer
     * to a key, so it gets a new one. `less` leaves out the trailer that was the problem.
     */
    async retry(id: string, less = false) {
      const found = await current(id);
      if (!found?.problem) return;
      const { saw, undone, without } = found;
      const { what } = found;
      const rest = less && without && what.kind === "inspection" ? withoutTrailer(what, without) : undefined;
      await change(id, {
        problem: undefined,
        saw: undefined,
        without: undefined,
        key: crypto.randomUUID(),
        // The server doesn't have it, or the driver has checked. One taken back still has to be looked for.
        tried: !!undone,
        what: what.kind === "time" && saw !== undefined ? { ...what, was: saw } : (rest ?? what),
      });
      void flush();
    },
    flush,
    /** How many a person has waiting, also where they can't be shown or sent. */
    count: async (who: string) => (await everything()).filter((one) => one.owner === who).length,
    /** Throws away everything a person has waiting, or everybody's where it isn't known who is leaving. */
    async clear(who = owner) {
      const all = [...(await everything()), ...loose.values()];
      for (const { id, owner } of all) if (!who || owner === who) await drop(id);
    },
  };
}

export type Outbox = ReturnType<typeof createOutbox>;
export const outbox = createOutbox();
