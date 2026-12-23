import { store } from "./db.js";

// What the driver entered and the server doesn't have yet. An entry is written to the browser's database
// before anything else, so closing the app or losing signal loses nothing. Times go in the order they were
// made: a departure means nothing before its arrival. Papers go beside them, so that a slow upload holds up no
// arrival.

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
  | Paper;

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
}

/** What became of sending one: done, turned down with a reason, half done, or to be tried again later. */
export type Outcome = "done" | "later" | { refused: string; saw?: string | null } | { next: What };
export type Send = (entry: Entry, pages: () => Promise<Pages | undefined>) => Promise<Outcome>;

export interface Shelf {
  all(): Promise<Entry[]>;
  /** False when it could not be written down. Pages are given once, with the new entry. */
  put(entry: Entry, pages?: Pages): Promise<boolean>;
  pages(id: string): Promise<Pages | undefined>;
  remove(id: string): Promise<unknown>;
}

export const browserShelf: Shelf = {
  all: async () =>
    (await store<Entry[]>("outbox", "readonly", (rows) => rows.getAll()))?.result.sort(
      (a, b) => a.at - b.at,
    ) ?? [],
  put: async (entry, pages) =>
    !!(await store(["outbox", "pages"], "readwrite", (rows, others) => {
      if (pages) others.put(pages, entry.id);
      return rows.put(entry);
    })),
  pages: async (id) => (await store<Pages | undefined>("pages", "readonly", (rows) => rows.get(id)))?.result,
  remove: (id) =>
    store(["outbox", "pages"], "readwrite", (rows, others) => {
      others.delete(id);
      return rows.delete(id);
    }),
};

const LOCK = "olliefms-driver.outbox";
interface Lane {
  lock: string;
  takes(entry: Entry): boolean;
  running: boolean;
  again: boolean;
  failures: number;
  timer: ReturnType<typeof setTimeout> | undefined;
}
const lane = (lock: string, takes: Lane["takes"]): Lane => ({
  lock,
  takes,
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
    lane(LOCK, ({ what }) => what.kind !== "paper"),
    lane(`${LOCK}.papers`, ({ what }) => what.kind === "paper"),
  ];
  /** Written nowhere but here, because the browser has no room or no database. Whoever's they are, they stay. */
  const loose = new Map<string, Entry>();
  const loosePages = new Map<string, Pages>();
  const listeners = new Set<() => void>();
  const channel = globalThis.BroadcastChannel ? new BroadcastChannel("olliefms-driver.outbox") : undefined;

  const show = (next: Entry[]) => {
    entries = next;
    for (const listener of listeners) listener();
  };
  const tellOthers = () => channel?.postMessage("changed");
  const read = async () => {
    const mine = owner;
    if (!mine) return show([]);
    const found = (await shelf.all()).filter((entry) => entry.owner === mine);
    if (owner !== mine) return;
    const ids = new Set(found.map(({ id }) => id));
    show(
      [...found, ...[...loose.values()].filter((one) => one.owner === mine && !ids.has(one.id))].sort(
        (a, b) => a.at - b.at,
      ),
    );
  };
  const put = async (entry: Entry) => {
    // Pages that found no room before go along each time, until there is some.
    if (await shelf.put(entry, loosePages.get(entry.id))) {
      loose.delete(entry.id);
      loosePages.delete(entry.id);
    } else loose.set(entry.id, entry);
  };
  /** An entry as it is now, which another tab may have changed or sent. */
  const current = async (id: string) => (await shelf.all()).find((entry) => entry.id === id) ?? loose.get(id);
  const change = async (id: string, part: Partial<Entry>) => {
    const found = await current(id);
    if (!found) return undefined;
    const next = { ...found, ...part };
    show(entries.map((entry) => (entry.id === id ? next : entry)));
    await put(next);
    tellOthers();
    return next;
  };
  const drop = async (id: string) => {
    loose.delete(id);
    loosePages.delete(id);
    show(entries.filter((entry) => entry.id !== id));
    await shelf.remove(id);
    tellOthers();
  };

  const run = async ({ takes }: Lane) => {
    for (;;) {
      await read();
      // With no signal nothing leaves, so nothing counts as tried. The browser says when it is back.
      if (globalThis.navigator?.onLine === false) return true;
      const first = entries.find((entry) => !entry.problem && takes(entry));
      if (!first || !send || !owner) return true;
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
      const outcome = await how(next, async () => loosePages.get(next.id) ?? shelf.pages(next.id));
      if (owner !== mine) return true;
      if (outcome === "later") return false;
      if (typeof outcome === "object" && "next" in outcome) {
        await change(next.id, { what: outcome.next, key: crypto.randomUUID(), tried: false });
        continue;
      }
      const undoneSince = !next.undone && (await current(next.id))?.undone;
      if (outcome === "done") {
        // It got there, and was taken back while it did: around again, to clear it.
        if (!undoneSince) await drop(next.id);
      } else if (undoneSince) await drop(next.id);
      else await change(next.id, { problem: outcome.refused, saw: outcome.saw });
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
    if (owner && send) await Promise.all(lanes.map(flushLane));
  };

  channel?.addEventListener("message", () => void read());
  globalThis.addEventListener?.("online", () => void flush());
  globalThis.document?.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void flush();
  });

  return {
    entries: () => entries,
    /** Some entries would be lost if the app closed now. */
    loose: () => loose.size > 0,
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
      show([...entries, made]);
      loose.set(made.id, made);
      if (pages) loosePages.set(made.id, pages);
      await put(made);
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
        if (found.what.kind !== "time") return false;
        await change(id, { undone: true, key: crypto.randomUUID() });
        void flush();
        return true;
      };
      return navigator.locks
        ? navigator.locks.request(mine.lock, { ifAvailable: true }, (lock) => act(!!lock))
        : act(!mine.running);
    },
    /**
     * Asks for a refused one again: the driver has seen why, and means it. The server remembers its answer
     * to a key, so it gets a new one.
     */
    async retry(id: string) {
      const found = await current(id);
      if (!found) return;
      const { what, saw, undone } = found;
      await change(id, {
        problem: undefined,
        saw: undefined,
        key: crypto.randomUUID(),
        // The server doesn't have it, or the driver has checked. One taken back still has to be looked for.
        tried: !!undone,
        what: what.kind === "time" && saw !== undefined ? { ...what, was: saw } : what,
      });
      void flush();
    },
    flush,
    /** Throws away everything this person has waiting. */
    async clear() {
      for (const { id } of entries) {
        loose.delete(id);
        loosePages.delete(id);
        await shelf.remove(id);
      }
      show([]);
      tellOthers();
    },
  };
}

export type Outbox = ReturnType<typeof createOutbox>;
export const outbox = createOutbox();
