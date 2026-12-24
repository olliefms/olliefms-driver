import { useQuery } from "@tanstack/react-query";
import { useApp, useEntries, useMe, useNow } from "../context.js";
import { can } from "../may.js";
import { MINUTE } from "../time.js";
import type { Trip } from "../trips/model.js";
import { estimateOf, hoursOf, questionOf } from "./model.js";

export function useHours() {
  const { client } = useApp().session;
  const me = useMe();
  const entries = useEntries();
  const now = useNow();
  const allowed = can(me, "hos.available");
  const {
    data: read,
    error,
    dataUpdatedAt,
  } = useQuery({
    queryKey: ["hours", "left"],
    enabled: allowed,
    refetchInterval: 5 * MINUTE,
    refetchOnReconnect: true,
    // An owner who drives may read everybody's.
    queryFn: async () => {
      for await (const one of client.hos.availableAll({ limit: 100 }))
        if (one.driver.id === me.driverProfileId) return one;
      return null;
    },
  });
  const data = allowed ? read : undefined;
  // Some are not sent yet, so no plan knows of them.
  const waiting = entries.some(({ what, problem }) => what.kind === "hours" && !problem);
  const hours = allowed ? hoursOf(data ?? undefined, dataUpdatedAt, entries) : undefined;
  return {
    hours,
    waiting,
    /** The driver said whether they were off duty, and the server hasn't said yet what that leaves. */
    answered: !hours && (waiting || (!!data?.entered && !data.unusable)),
    /** Not once it was answered, or other hours were entered. */
    question:
      waiting || !can(me, "hos.hours.create")
        ? undefined
        : questionOf(estimateOf(data ?? undefined), dataUpdatedAt, now),
    unusable: (data?.unusable ?? null) as string | null,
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
