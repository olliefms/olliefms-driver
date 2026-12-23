import { store } from "../db.js";
import type { Pages } from "../outbox.js";

// The photos taken and not sent yet. A phone short of memory closes the app while its camera is open, so they
// are written down as they are taken.

const PREFIX = "draft ";
let held: { owner: string; pages: Pages } | undefined;

export async function readDraft(owner: string): Promise<Pages> {
  if (held?.owner === owner) return held.pages;
  const found = await store<Pages | undefined>("pages", "readonly", (rows) => rows.get(PREFIX + owner));
  return found?.result ?? [];
}

export async function keepDraft(owner: string, pages: Pages) {
  held = { owner, pages };
  await store(
    "pages",
    "readwrite",
    (rows): IDBRequest => (pages.length ? rows.put(pages, PREFIX + owner) : rows.delete(PREFIX + owner)),
  );
}

/** Everybody's, for when somebody signs out. */
export async function clearDrafts() {
  held = undefined;
  await store("pages", "readwrite", (rows) => rows.delete(IDBKeyRange.bound(PREFIX, `${PREFIX}\uffff`)));
}
