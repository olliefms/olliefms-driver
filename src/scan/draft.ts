import { useSyncExternalStore } from "react";
import { store } from "../db.js";
import type { Pages } from "../outbox.js";

// The photos taken and not sent yet. A phone short of memory closes the app while its camera is open, so they
// are written down as they are taken. They stay while the driver looks at another page.

const PREFIX = "draft ";
let held: { owner: string; pages: Pages } | undefined;
const listeners = new Set<() => void>();
const hold = (owner: string, pages: Pages) => {
  held = { owner, pages };
  for (const listener of listeners) listener();
};
const write = (owner: string) => {
  const pages = held?.owner === owner ? held.pages : [];
  return store(
    "pages",
    "readwrite",
    (rows): IDBRequest => (pages.length ? rows.put(pages, PREFIX + owner) : rows.delete(PREFIX + owner)),
  );
};

/** Undefined until it is read. */
export const useDraft = (owner: string): Pages | undefined =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => (held?.owner === owner ? held.pages : undefined),
  );

export async function readDraft(owner: string): Promise<Pages> {
  if (held?.owner !== owner) {
    const found = await store<Pages | undefined>("pages", "readonly", (rows) => rows.get(PREFIX + owner));
    if (held?.owner !== owner) hold(owner, found?.result ?? []);
  }
  return held?.pages ?? [];
}

export async function setDraft(owner: string, change: (pages: Pages) => Pages) {
  hold(owner, change(await readDraft(owner)));
  await write(owner);
}

/** Its photos went into an entry. The copy on the phone stays until that entry is safe. */
export async function handOver(owner: string, safe: Promise<void>) {
  hold(owner, []);
  await safe;
  // As it is by then: the driver may have begun the next one.
  await write(owner);
}

/** Somebody's, or everybody's where it isn't known who is leaving. */
export async function clearDraft(owner?: string) {
  held = undefined;
  for (const listener of listeners) listener();
  await store("pages", "readwrite", (rows) =>
    rows.delete(owner ? PREFIX + owner : IDBKeyRange.bound(PREFIX, `${PREFIX}\uffff`)),
  );
}
