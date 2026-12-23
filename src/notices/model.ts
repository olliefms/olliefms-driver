import type { Result } from "@olliefms/sdk";

export type Notice = Result<"notifications.list">["items"][number];

const PAGES: Record<string, string> = {
  trips: "/trips",
  expenses: "/pay/receipts",
  settlements: "/pay/statements",
};

/** Where an alert leads: for a driver the server may name another page than the office's. */
export const pageOfNotice = ({ path, payload }: Pick<Notice, "path" | "payload">): string | undefined =>
  pageOf(typeof payload.selfPath === "string" ? payload.selfPath : path);

/** The page of this app for one of the server's own paths, which is never followed as it is. */
export function pageOf(path: string | null | undefined): string | undefined {
  if (path === "/me/driver") return "/license";
  if (path === "/me/permit-book") return "/truck/permits";
  const [, kind = "", id] = /^\/(\w+)\/([\w-]+)$/.exec(path ?? "") ?? [];
  return id && Object.hasOwn(PAGES, kind) ? `${PAGES[kind]}/${id}` : undefined;
}

/** The unread ones, newest first, that came after the last one dealt with. */
export const arrived = (list: Notice[] | undefined, upTo = 0): Notice[] =>
  (list ?? []).filter(({ id, readAt }) => id > upTo && !readAt);
