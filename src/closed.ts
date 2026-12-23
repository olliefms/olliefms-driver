import { useSyncExternalStore } from "react";

// A company whose account is closed: the server refuses everything but the question who is signed in, and has
// deleted nothing. The app goes on as it does with no signal: it shows what it has read and keeps what is entered.
// It asks nothing else of the server until that one answer says that the account is open again.

let closed = false;
const listeners = new Set<() => void>();

export const closedNow = () => closed;
export function setClosed(now: boolean) {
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
export const closedIn = (me: unknown): boolean =>
  (me as { company?: { status?: string } } | undefined)?.company?.status === "closed";

/** What a request fails with. The SDK tells of it as of a lost connection, with this as the cause. */
class AccountClosed extends TypeError {
  constructor() {
    super("The account is closed");
  }
}
export const becauseClosed = (e: unknown) => e instanceof Error && e.cause instanceof AccountClosed;

/** Goes up with every write that the server has, or may have: anything but one it turned down. */
let writes = 0;
export const writesNow = () => writes;

/** What a closed company's server still answers, of what this app asks. */
const OPEN = ["/v1/me", "/v1/system/version"];

/** Fails as with no signal while the account is closed, so that nothing entered counts as refused. */
export function unlessClosed(server: string, send: typeof fetch): typeof fetch {
  const open = OPEN.map((path) => server + path);
  return async (input, init) => {
    const asked = input instanceof Request ? input : undefined;
    const url = asked?.url ?? String(input);
    const method = init?.method ?? asked?.method ?? "GET";
    if (closed && !(method === "GET" && open.includes(url))) throw new AccountClosed();
    let res: Response | undefined;
    try {
      res = await send(input, init);
    } finally {
      if (method !== "GET" && !(res && res.status >= 400 && res.status < 500)) writes++;
    }
    if (res.status !== 403) return res;
    const problem = await res
      .clone()
      .json()
      .catch(() => null);
    if (!String(problem?.type).endsWith("/company-closed")) return res;
    setClosed(true);
    throw new AccountClosed();
  };
}
