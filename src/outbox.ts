import { store } from "./db.js";

// What the driver entered and the server doesn't have yet. An entry is written to the browser's database
// before anything else, so closing the app or losing signal loses nothing. Entries go in the order they were
// made: a departure means nothing before its arrival.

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
    };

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
  /** Why the server, or the app, won't take it as it is. It then waits for the driver. */
  problem?: string;
}

/** What became of sending one: done, turned down with a reason, or to be tried again later. */
export type Outcome = "done" | "later" | { refused: string };

export interface Shelf {
  all(): Promise<Entry[]>;
  /** False when it could not be written down. */
  put(entry: Entry): Promise<boolean>;
  remove(id: string): Promise<unknown>;
}

export const browserShelf: Shelf = {
  all: async () =>
    (await store<Entry[]>("outbox", "readonly", (rows) => rows.getAll()))?.result.sort(
      (a, b) => a.at - b.at,
    ) ?? [],
  put: async (entry) => !!(await store("outbox", "readwrite", (rows) => rows.put(entry))),
  remove: (id) => store("outbox", "readwrite", (rows) => rows.delete(id)),
};

const WAITS = [5_000, 10_000, 20_000, 40_000, 60_000];

export function createOutbox(shelf: Shelf = browserShelf) {
  let owner: string | null = null;
  let send: ((entry: Entry) => Promise<Outcome>) | undefined;
  let entries: Entry[] = [];
  let running = false;
  let again = false;
  let failures = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Written nowhere but here, because the browser has no room or no database. */
  const loose = new Set<string>();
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
      [...found, ...entries.filter(({ id }) => loose.has(id) && !ids.has(id))].sort((a, b) => a.at - b.at),
    );
  };
  const put = async (entry: Entry) => {
    const kept = await shelf.put(entry);
    if (kept) loose.delete(entry.id);
    else loose.add(entry.id);
    return kept;
  };
  const change = async (id: string, part: Partial<Entry>) => {
    const found = entries.find((entry) => entry.id === id);
    if (!found) return undefined;
    const next = { ...found, ...part };
    show(entries.map((entry) => (entry.id === id ? next : entry)));
    await put(next);
    return next;
  };
  const drop = async (id: string) => {
    loose.delete(id);
    show(entries.filter((entry) => entry.id !== id));
    await shelf.remove(id);
    tellOthers();
  };

  const run = async () => {
    await read();
    for (;;) {
      const next = entries.find((entry) => !entry.problem);
      if (!next || !send || !owner) return true;
      const mine = owner;
      const how = send;
      // Marked before it leaves: from here on the server may have it, whatever comes back.
      if (!next.tried) await change(next.id, { tried: true });
      // Somebody else signed in meanwhile, or the driver took it back.
      if (owner !== mine) return true;
      const outcome = await how(next);
      if (owner !== mine) return true;
      if (outcome === "later") return false;
      if (outcome === "done") await drop(next.id);
      else {
        await change(next.id, { problem: outcome.refused });
        tellOthers();
      }
    }
  };

  const flush = async () => {
    if (!owner || !send) return;
    if (running) {
      again = true;
      return;
    }
    running = true;
    clearTimeout(timer);
    timer = undefined;
    try {
      do {
        again = false;
        // One tab sends at a time, and reads first what another has sent.
        const sent = navigator.locks
          ? await navigator.locks.request("olliefms-driver.outbox", run)
          : await run();
        if (sent) failures = 0;
        else {
          timer = setTimeout(flush, WAITS[Math.min(failures, WAITS.length - 1)]);
          failures += 1;
        }
      } while (again && timer === undefined);
    } finally {
      running = false;
    }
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
    async open(who: string | null, how?: (entry: Entry) => Promise<Outcome>) {
      if (who !== owner) loose.clear();
      owner = who;
      send = how;
      clearTimeout(timer);
      timer = undefined;
      failures = 0;
      await read();
      void flush();
    },
    async add(entry: Omit<Entry, "id" | "key" | "owner" | "at">): Promise<Entry> {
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
      loose.add(made.id);
      await put(made);
      tellOthers();
      void flush();
      return made;
    },
    /** Takes one back, and says whether the server can't have it yet. */
    async takeBack(id: string): Promise<boolean> {
      const found = entries.find((entry) => entry.id === id);
      if (!found || (found.tried && !found.problem)) return false;
      await drop(id);
      return true;
    },
    /** Asks for a refused one again. The server remembers its answer to a key, so it gets a new one. */
    async retry(id: string) {
      await change(id, { problem: undefined, key: crypto.randomUUID() });
      void flush();
    },
    flush,
    /** Throws away everything this person has waiting. */
    async clear() {
      for (const { id } of entries) await shelf.remove(id);
      loose.clear();
      show([]);
      tellOthers();
    },
  };
}

export type Outbox = ReturnType<typeof createOutbox>;
export const outbox = createOutbox();
