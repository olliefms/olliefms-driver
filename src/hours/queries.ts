import { can } from "@olliefms/sdk";
import { useQuery } from "@tanstack/react-query";
import { useApp, useEntries, useMe } from "../context.js";
import { MINUTE } from "../time.js";
import type { Trip } from "../trips/model.js";
import { hoursOf } from "./model.js";

export function useHours() {
  const { client } = useApp().session;
  const me = useMe();
  const entries = useEntries();
  const { data, error, dataUpdatedAt } = useQuery({
    queryKey: ["hours", "left"],
    enabled: can(me, "hos.available"),
    refetchInterval: 5 * MINUTE,
    refetchOnReconnect: true,
    // An owner who drives may read everybody's.
    queryFn: async () => {
      for await (const one of client.hos.availableAll({ limit: 100 }))
        if (one.driver.id === me.driverProfileId) return one;
      return null;
    },
  });
  return {
    hours: hoursOf(data ?? undefined, dataUpdatedAt, entries),
    /** Some are not sent yet, so no plan knows of them. */
    waiting: entries.some(({ what, problem }) => what.kind === "hours" && !problem),
    unusable: data?.unusable ?? null,
    known: data !== undefined,
    error,
  };
}

/** What is left of the trip, laid against those hours. */
export function usePlan(trip: Trip | undefined) {
  const { client } = useApp().session;
  return useQuery({
    queryKey: ["hours", "plan", trip?.id],
    enabled: can(useMe(), "trips.hoursPlan") && !!trip,
    refetchInterval: 5 * MINUTE,
    refetchOnReconnect: true,
    retry: false,
    queryFn: () => client.trips.hoursPlan(trip?.id ?? ""),
  });
}
