import type { Entry, Shelf } from "./outbox.js";

// The browser's database answers later, and an app closed before it has loses what it was told. So what is done to
// an entry is first noted in localStorage, before the screen changes. The note goes once the database has it.
// A page that is closed or put away is covered. A browser that is itself killed may not have its last seconds of
// localStorage on disk: then the note is lost, or one already cleared is back. So an entry found in a note when the app
// starts counts as sent before, and the server is asked first.

const NOTE = "olliefms-driver.noted:";
/** Instead of an entry: it was taken off. */
const OFF = "null";

/** What is noted, by entry. */
function notes(): Map<string, string> {
  const found = new Map<string, string>();
  try {
    for (const key of Object.keys(localStorage))
      if (key.startsWith(NOTE)) found.set(key.slice(NOTE.length), localStorage.getItem(key) ?? OFF);
  } catch {
    // No storage, no notes.
  }
  return found;
}
const same = (a: Map<string, string>, b: Map<string, string>) =>
  a.size === b.size && [...a].every(([id, text]) => b.get(id) === text);

/** Gives what to do once the database has it. */
function note(id: string, text: string): () => void {
  const key = NOTE + id;
  let there: string | null = text;
  try {
    localStorage.setItem(key, text);
  } catch {
    // No room. The older note, if any, is all there is until the database has the newer.
    there = localStorage.getItem(key);
  }
  return () => {
    // Unless something newer was noted meanwhile, here or in another tab.
    if (localStorage.getItem(key) === there) localStorage.removeItem(key);
  };
}
/** The entry in a note. None in one that can't be read, which is left where it is. */
function entryIn(text: string): Entry | undefined {
  try {
    return (JSON.parse(text) as Entry | null) ?? undefined;
  } catch {
    return undefined;
  }
}

export function noted(shelf: Shelf): Shelf {
  let started = false;
  const remove = async (id: string) => {
    const done = note(id, OFF);
    const removed = await shelf.remove(id);
    if (removed) done();
    return removed;
  };
  const put: Shelf["put"] = async (entry, pages) => {
    // Photos are too big to note, and an entry must not be there without them.
    const done = pages?.length ? undefined : note(entry.id, JSON.stringify(entry));
    const written = await shelf.put(entry, pages);
    if (written) done?.();
    return written;
  };
  return {
    async all() {
      if (!started) {
        started = true;
        for (const text of notes().values()) {
          const entry = entryIn(text);
          if (entry) void put({ ...entry, tried: true });
        }
      }
      let before = notes();
      let rows = await shelf.all();
      let after = notes();
      // One written down while the shelf was read may be in neither.
      for (let i = 0; i < 5 && !same(before, after); i++) {
        before = after;
        rows = await shelf.all();
        after = notes();
      }
      if (!rows) return undefined;
      const all = new Map(rows.map((entry) => [entry.id, entry]));
      for (const [id, text] of after) {
        const entry = entryIn(text);
        if (entry) all.set(id, entry);
        else if (text === OFF) {
          all.delete(id);
          // The app was closed before it was gone.
          void remove(id);
        }
      }
      return [...all.values()].sort((a, b) => a.at - b.at);
    },
    noted: () => [...notes().values()].flatMap((text) => entryIn(text) ?? []),
    put,
    remove,
    pages: (id) => shelf.pages(id),
  };
}
