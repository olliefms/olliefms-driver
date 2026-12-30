import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import type { Me } from "../auth/session.js";
import { useApp, useEntries, useMe } from "../context.js";
import { can } from "../may.js";
import { HOUR, MINUTE } from "../time.js";
import { useTrips } from "../trips/queries.js";
import type { Book } from "./book.js";
import { missing, withWaiting } from "./model.js";

/** The truck the driver is in, as the server has it. */
export function useEquipment(me: Me) {
  const { client } = useApp().session;
  return useQuery({
    queryKey: ["truck", "equipment"],
    enabled: can(me, "me.equipment"),
    refetchInterval: 5 * MINUTE,
    queryFn: () => client.me.equipment(),
  });
}

/** The same, with what is still to be sent already done to it. */
export function useTruck() {
  const entries = useEntries();
  const query = useEquipment(useMe());
  const truck = useMemo(() => query.data && withWaiting(query.data, entries), [query.data, entries]);
  return { truck, error: query.error };
}

/** The trip's trailers that aren't hooked. */
export function useMissing() {
  const entries = useEntries();
  const { truck } = useTruck();
  const { current } = useTrips();
  return truck && missing(truck, current, entries);
}

/** The papers to carry in the cab. Read before anybody asks, since they are asked for where there is no signal. */
export function useBook(me: Me) {
  const { client } = useApp().session;
  return useQuery({
    queryKey: ["truck", "book"],
    enabled: can(me, "me.permitBook"),
    staleTime: 10 * MINUTE,
    refetchInterval: HOUR,
    queryFn: (): Promise<Book> => client.me.permitBook(),
  });
}
