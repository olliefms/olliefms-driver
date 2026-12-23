import { can } from "@olliefms/sdk";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import type { Me } from "../auth/session.js";
import { useApp, useMe } from "../context.js";
import { MINUTE } from "../time.js";
import type { Notice } from "./model.js";
import { keepPush } from "./push.js";

const MOST = 50;

export function useAlerts() {
  const { client } = useApp().session;
  const allowed = can(useMe(), "notifications.list");
  return useQuery({
    queryKey: ["notices", "list"],
    enabled: allowed,
    refetchInterval: MINUTE,
    queryFn: async () => (await client.notifications.list({ order: "newest", limit: MOST })).items,
  });
}

export const useUnread = (): number => useAlerts().data?.filter(({ readAt }) => !readAt).length ?? 0;

/** Marks one read, or everything up to one. A refusal shows by their staying unread. */
export function useMarkRead() {
  const { client } = useApp().session;
  const queries = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: async (which: { id: number } | { upTo: number }): Promise<void> => {
      if ("id" in which) await client.notifications.markRead(String(which.id));
      else await client.notifications.markAllRead(which);
    },
    onMutate: (which) => {
      const now = new Date().toISOString();
      queries.setQueryData<Notice[]>(["notices", "list"], (was) =>
        was?.map((one) =>
          !one.readAt && ("id" in which ? one.id === which.id : one.id <= which.upTo)
            ? { ...one, readAt: now }
            : one,
        ),
      );
    },
    onSettled: () => queries.invalidateQueries({ queryKey: ["notices"] }),
  });
}

/** An alert says that a trip changed, or money was decided on, so those are read again with it. */
export function useAlertsLive(me: Me) {
  const { session } = useApp();
  const queries = useQueryClient();
  const allowed = can(me, "notifications.stream");
  useEffect(() => {
    if (!allowed) return;
    const read = () => {
      for (const about of ["notices", "trips", "tips", "receipts", "statements"])
        queries.invalidateQueries({ queryKey: [about] });
    };
    let stopped = new AbortController();
    let since = Date.now();
    const listen = async () => {
      stopped = new AbortController();
      const stream = session.client.notifications.stream({ signal: stopped.signal });
      for await (const _ of stream) read();
    };
    const start = () => void listen().catch(() => {});
    // A phone freezes a page put away, and its stream dies without a word. Held only while the app is seen.
    const turn = () => {
      if (document.visibilityState === "hidden") {
        stopped.abort();
        since = Date.now();
      } else {
        start();
        if (Date.now() - since > 5_000) read();
      }
    };
    if (document.visibilityState === "visible") start();
    document.addEventListener("visibilitychange", turn);
    // One begun or broken without signal waits long before it tries again.
    const back = () => {
      if (document.visibilityState === "visible") {
        stopped.abort();
        start();
      }
      read();
    };
    addEventListener("online", back);
    return () => {
      stopped.abort();
      document.removeEventListener("visibilitychange", turn);
      removeEventListener("online", back);
    };
  }, [allowed, session, queries]);
}

/** Puts the phone's own alerts right at each opening. */
export function useKeptPush(me: Me) {
  const { client } = useApp().session;
  const allowed = can(me, "push.subscribe");
  useEffect(() => {
    if (allowed) keepPush(client, me.id).catch(() => {});
  }, [allowed, client, me.id]);
}
