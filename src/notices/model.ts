import type { OperationId, Result } from "@olliefms/sdk";
import type { Me } from "../auth/session.js";
import { can } from "../may.js";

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
  // One payment for several receipts.
  if (path === "/expenses") return "/pay?show=receipts";
  // Only the driver it is about gets one that leads there.
  if (/^\/drivers\/[\w-]+\/bonuses$/.test(path ?? "")) return "/pay/bonuses";
  const [, kind = "", id] = /^\/(\w+)\/([\w-]+)$/.exec(path ?? "") ?? [];
  return id && Object.hasOwn(PAGES, kind) ? `${PAGES[kind]}/${id}` : undefined;
}

const NEEDS: [string, OperationId][] = [
  ["/pay/receipts/", "expenses.get"],
  ["/pay?show=receipts", "expenses.list"],
  ["/pay/statements/", "settlements.get"],
  ["/pay/bonuses", "settlements.list"],
];

/** The same, where this driver may open it. What it tells of stays news without. */
export function linkOf(me: Pick<Me, "scopes" | "scopePrefix">, notice: Pick<Notice, "path" | "payload">) {
  const page = pageOfNotice(notice);
  const call = NEEDS.find(([start]) => page?.startsWith(start))?.[1];
  return call && !can(me, call) ? undefined : page;
}

/** The unread ones, newest first, that came after the last one dealt with. */
export const arrived = (list: Notice[] | undefined, upTo = 0): Notice[] =>
  (list ?? []).filter(({ id, readAt }) => id > upTo && !readAt);
