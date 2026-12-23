import { can } from "@olliefms/sdk";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import type { Me } from "../auth/session.js";
import { useApp, useEntries, useMe } from "../context.js";
import { HOUR, MINUTE } from "../time.js";
import { withWaiting } from "./model.js";

/** The truck the driver is in, with what is still to be sent already done to it. */
export function useTruck() {
  const { client } = useApp().session;
  const entries = useEntries();
  const query = useQuery({
    queryKey: ["truck", "equipment"],
    enabled: can(useMe(), "me.equipment"),
    refetchInterval: 5 * MINUTE,
    queryFn: () => client.me.equipment(),
  });
  const truck = useMemo(() => query.data && withWaiting(query.data, entries), [query.data, entries]);
  return { truck, error: query.error };
}

/** The papers to carry in the cab. Read before anybody asks, since they are asked for where there is no signal. */
export function useBook(me: Me) {
  const { client } = useApp().session;
  return useQuery({
    queryKey: ["truck", "book"],
    enabled: can(me, "me.permitBook"),
    staleTime: 10 * MINUTE,
    refetchInterval: HOUR,
    queryFn: () => client.me.permitBook(),
  });
}
