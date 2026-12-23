import { useSyncExternalStore } from "react";
import { store } from "../db.js";
import type { Pages } from "../outbox.js";

// The photos taken and not sent yet. A phone short of memory closes the app while its camera is open, so they
// are written down as they are taken. They stay while the driver looks at another page.

const PREFIX = "draft ";
/** By whose they are, or by whose and what they are for. */
const held = new Map<string, Pages>();
const listeners = new Set<() => void>();
const tell = () => {
  for (const listener of listeners) listener();
};
const hold = (owner: string, pages: Pages) => {
  held.set(owner, pages);
  tell();
};
const write = (owner: string) => {
  const pages = held.get(owner) ?? [];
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
    () => held.get(owner),
  );

export async function readDraft(owner: string): Promise<Pages> {
  if (!held.has(owner)) {
    const found = await store<Pages | undefined>("pages", "readonly", (rows) => rows.get(PREFIX + owner));
    if (!held.has(owner)) hold(owner, found?.result ?? []);
  }
  return held.get(owner) ?? [];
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

/** All of somebody's, or everybody's where it isn't known who is leaving. */
export async function clearDraft(owner = "") {
  for (const key of [...held.keys()]) if (key.startsWith(owner)) held.delete(key);
  tell();
  const first = PREFIX + owner;
  await store("pages", "readwrite", (rows) => rows.delete(IDBKeyRange.bound(first, `${first}\uffff`)));
}
