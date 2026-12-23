import { useSyncExternalStore } from "react";

// A company whose account is closed or suspended: the server refuses what is asked, and has deleted nothing. The app
// goes on as it does with no signal: it shows what it has read and keeps what is entered. It asks one thing until the
// account is open again: a closed company's server still says who is signed in, and a suspended one's refuses even
// that and the renewal of a sign-in, so there it is GET /v1/brand, which needs none.

export type Closed = "closed" | "suspended";
let closed: Closed | null = null;
const listeners = new Set<() => void>();

export const closedNow = () => closed;
export function setClosed(now: Closed | null) {
  if (now === closed) return;
  closed = now;
  for (const listener of listeners) listener();
}
export function onClosed(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
export const useClosed = () => useSyncExternalStore(onClosed, closedNow);

/** What GET /v1/me says of it. A server from before it could say has no closed companies. */
export const closedIn = (me: unknown): Closed | null =>
  (me as { company?: { status?: string } } | undefined)?.company?.status === "closed" ? "closed" : null;

const CODES: Record<string, Closed> = { "company-closed": "closed", "tenant-suspended": "suspended" };
/** Whether the server refused because of the account. */
export async function closedBy(res: Response): Promise<Closed | null> {
  if (res.status !== 403) return null;
  const problem = await res
    .clone()
    .json()
    .catch(() => null);
  return CODES[String(problem?.type).split("/").at(-1) ?? ""] ?? null;
}

/**
 * Asks whether the company is still suspended. Undefined where nothing says: with no signal, or from a server in trouble.
 */
export async function isSuspended(server: string): Promise<boolean | undefined> {
  try {
    const res = await fetch(`${server}/v1/brand`, { signal: AbortSignal.timeout(15_000), cache: "no-store" });
    if ((await closedBy(res)) === "suspended") return true;
    return res.status >= 500 || [408, 429].includes(res.status) ? undefined : false;
  } catch {
    return undefined;
  }
}

/** What a request fails with. The SDK mostly tells of it as of a lost connection, with this as the cause. */
class AccountClosed extends TypeError {
  constructor(readonly why: Closed) {
    super(`Your company's account is ${why}.`);
  }
}
/** What to tell of a request that failed because of the account. */
export function toldClosed(e: unknown): string | undefined {
  const found = e instanceof Error && e.cause instanceof AccountClosed ? e.cause : e;
  return found instanceof AccountClosed ? found.message : undefined;
}

/** A suspended company's server renews no sign-in, so nothing is to try. */
export function unlessSuspended() {
  if (closed === "suspended") throw new AccountClosed(closed);
}

/** Notices the server's word on the account in any answer, those to a sign-in or its renewal too. */
export const noticing =
  (send: typeof fetch): typeof fetch =>
  async (input, init) => {
    const res = await send(input, init);
    const why = await closedBy(res);
    if (!why) return res;
    setClosed(why);
    throw new AccountClosed(why);
  };

/** Goes up with every write that the server has, or may have: anything but one it turned down. */
let writes = 0;
export const writesNow = () => writes;

/** What a closed company's server still answers, of what this app asks. */
const OPEN = ["/v1/me", "/v1/system/version"];

/** Fails as with no signal while the account is closed, so that nothing entered counts as refused. */
export function unlessClosed(server: string, send: typeof fetch): typeof fetch {
  const open = OPEN.map((path) => server + path);
  return noticing(async (input, init) => {
    const asked = input instanceof Request ? input : undefined;
    const url = asked?.url ?? String(input);
    const method = init?.method ?? asked?.method ?? "GET";
    if (closed && !(closed === "closed" && method === "GET" && open.includes(url)))
      throw new AccountClosed(closed);
    let res: Response | undefined;
    try {
      res = await send(input, init);
      return res;
    } finally {
      if (method !== "GET" && !(res && res.status >= 400 && res.status < 500)) writes++;
    }
  });
}
