import type { Entry, Shelf } from "./outbox.js";

// The browser's database answers later, and an app closed before it has loses what it was told. So what is done to
// an entry is first noted in localStorage, which is written before the screen changes. The note goes once the
// database has it.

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

function note(id: string, text: string) {
  try {
    localStorage.setItem(NOTE + id, text);
  } catch {
    // No room. An older note would be taken for the truth.
    localStorage.removeItem(NOTE + id);
  }
}
/** Unless something newer was noted meanwhile, here or in another tab. */
function done(id: string, text: string) {
  if (localStorage.getItem(NOTE + id) === text) localStorage.removeItem(NOTE + id);
}

export function noted(shelf: Shelf): Shelf {
  const remove = async (id: string) => {
    note(id, OFF);
    const removed = await shelf.remove(id);
    if (removed) done(id, OFF);
    return removed;
  };
  return {
    async all() {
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
      for (const [id, text] of after)
        if (text === OFF) {
          all.delete(id);
          // The app was closed before it was gone.
          void remove(id);
        } else all.set(id, JSON.parse(text) as Entry);
      return [...all.values()].sort((a, b) => a.at - b.at);
    },
    async put(entry, pages) {
      const text = JSON.stringify(entry);
      // Photos are too big to note, and an entry must not be there without them: their form keeps them until it is.
      if (!pages) note(entry.id, text);
      const written = await shelf.put(entry, pages);
      if (written) done(entry.id, text);
      return written;
    },
    remove,
    pages: (id) => shelf.pages(id),
  };
}
