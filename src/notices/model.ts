import type { Result } from "@olliefms/sdk";

export type Notice = Result<"notifications.list">["items"][number];

const PAGES: Record<string, string> = {
  trips: "/trips",
  expenses: "/pay/receipts",
  settlements: "/pay/statements",
};

/** The page of this app for one of the server's own paths, which is never followed as it is. */
export function pageOf(path: string | null | undefined): string | undefined {
  const [, kind = "", id] = /^\/(\w+)\/([\w-]+)$/.exec(path ?? "") ?? [];
  return id && Object.hasOwn(PAGES, kind) ? `${PAGES[kind]}/${id}` : undefined;
}
