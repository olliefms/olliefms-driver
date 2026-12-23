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

/** Fails as with no signal while the account is closed, so that nothing entered counts as refused. */
export function unlessClosed(server: string, send: typeof fetch): typeof fetch {
  const me = `${server}/v1/me`;
  return async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (closed && url !== me) throw new TypeError("The account is closed");
    const res = await send(input, init);
    if (res.status !== 403) return res;
    const problem = await res
      .clone()
      .json()
      .catch(() => null);
    if (!String(problem?.type).endsWith("/company-closed")) return res;
    setClosed(true);
    throw new TypeError("The account is closed");
  };
}
