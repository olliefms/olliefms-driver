import type { QueryClient } from "@tanstack/react-query";
import { store } from "./db.js";
import { DAY } from "./time.js";

// What stays in the browser for opening the app with no signal: the driver's trips with their stops, what
// other drivers said about those stops, and the alerts. No pay.

const KEPT = ["trips/open", "trips/one", "tips", "notices/list"];
/** A driver can be without signal for days, and an old trip still has the address. The page says how old it is. */
const LONGEST = 7 * DAY;
const EVERY = 3_000;

type Row = [key: readonly unknown[], data: unknown, at: number];
interface Copy {
  /** The sign-in it was read under, and the version of the app that knows its shape. */
  owner: string;
  build: string;
  rows: Row[];
}

const wanted = (key: readonly unknown[]) => {
  const path = key.join("/");
  return KEPT.some((kept) => path === kept || path.startsWith(`${kept}/`));
};

const soon = () => new Promise<undefined>((resolve) => setTimeout(resolve, 1_000));

export const forgetKept = () => Promise.race([store("kept", "readwrite", (rows) => rows.clear()), soon()]);

/** What was kept for this sign-in, or nothing after a moment: the app must not wait long for it. */
export async function readKept(owner: string | null, now = Date.now()): Promise<Row[]> {
  const found = await Promise.race([
    store<Copy | undefined>("kept", "readonly", (rows) => rows.get("copy")),
    soon(),
  ]);
  const copy = found?.result;
  if (!copy) return [];
  if (copy.owner !== owner) {
    await forgetKept();
    return [];
  }
  return copy.build === __BUILD__ ? copy.rows.filter(([, , at]) => now - at < LONGEST) : [];
}

export function bringBack(queries: QueryClient, rows: Row[]) {
  // With no signal what is thrown away can't be read again, so it stays while another page is open.
  for (const kept of KEPT) queries.setQueryDefaults(kept.split("/"), { gcTime: LONGEST });
  for (const [key, data, updatedAt] of rows) {
    queries.setQueryData(key, data, { updatedAt });
    // However young, it is from before the app was closed: an alert may have come since.
    void queries.invalidateQueries({ queryKey: key, exact: true });
  }
}

/** Keeps a copy as things are read, for as long as the same sign-in lasts. */
export function keepCopy(queries: QueryClient, signInId: () => string | null): () => void {
  const owner = signInId();
  let waiting: ReturnType<typeof setTimeout> | undefined;
  const write = () => {
    clearTimeout(waiting);
    waiting = undefined;
    const now = Date.now();
    const rows = queries
      .getQueryCache()
      .getAll()
      .filter(
        ({ queryKey, state }) =>
          state.data !== undefined && wanted(queryKey) && now - state.dataUpdatedAt < LONGEST,
      )
      .map(({ queryKey, state }): Row => [queryKey, state.data, state.dataUpdatedAt]);
    if (!owner || !rows.length || signInId() !== owner) return;
    void store("kept", "readwrite", (kept) =>
      kept.put({ owner, build: __BUILD__, rows } satisfies Copy, "copy"),
    ).then(() => {
      // Somebody signed out, or another in, while it was written.
      if (signInId() !== owner) void forgetKept();
    });
  };
  const stop = queries.getQueryCache().subscribe(({ type, query }) => {
    if (type === "updated" && query.state.status === "success" && wanted(query.queryKey))
      waiting ??= setTimeout(write, EVERY);
  });
  // A phone may never come back to a page it put away.
  const away = () => document.visibilityState === "hidden" && waiting !== undefined && write();
  document.addEventListener("visibilitychange", away);
  return () => {
    clearTimeout(waiting);
    stop();
    document.removeEventListener("visibilitychange", away);
  };
}
