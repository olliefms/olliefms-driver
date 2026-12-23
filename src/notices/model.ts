import type { Result } from "@olliefms/sdk";

export type Notice = Result<"notifications.list">["items"][number];

/** The page of this app for one of the server's own paths, which is never followed as it is. */
export function pageOf(path: string | null | undefined): string | undefined {
  const [, trip] = /^\/trips\/([\w-]+)$/.exec(path ?? "") ?? [];
  return trip && `/trips/${trip}`;
}
