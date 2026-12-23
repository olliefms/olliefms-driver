import { can, OllieApiError } from "@olliefms/sdk";
import { useQueries, useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { useApp, useEntries, useMe } from "../context.js";
import { refused } from "../save.js";
import { MINUTE } from "../time.js";
import { inOrder, isUnderWay, OPEN, type Trip, withEntries } from "./model.js";
import { type Change, changes, look, onSeen, readSeen, setSeen } from "./seen.js";

/** The driver's open trips, with what is still to be sent already in them. */
export function useTrips() {
  const { client } = useApp().session;
  const entries = useEntries();
  const query = useQuery({
    queryKey: ["trips", "open"],
    // The alerts stream says when to read sooner.
    refetchInterval: MINUTE,
    queryFn: async ({ signal }) => {
      const open = async () => {
        const trips: Trip[] = [];
        for await (const trip of client.trips.listAll({ status: OPEN, limit: 100 }, { signal }))
          trips.push(trip);
        return trips;
      };
      // Finished ones stay "delivered" until the office closes them, which it may never do.
      const finished = client.trips.list({ status: ["delivered"], order: "newest", limit: 5 }, { signal });
      const [ahead, { items }] = await Promise.all([open(), finished]);
      // One finished between the two answers is in both.
      return [...ahead.filter(({ id }) => !items.some((one) => one.id === id)), ...items];
    },
  });
  const trips = useMemo(() => query.data?.map((trip) => withEntries(trip, entries)), [query.data, entries]);
  return {
    trips,
    ...inOrder(trips ?? []),
    error: query.error,
    dataUpdatedAt: query.dataUpdatedAt,
    refetch: query.refetch,
  };
}

/** One trip: as the list has it, or read by itself where it is over. */
export function useTrip(id: string) {
  const { client } = useApp().session;
  const entries = useEntries();
  const open = useTrips();
  const listed = open.trips?.find((trip) => trip.id === id);
  const query = useQuery({
    queryKey: ["trips", "one", id],
    enabled: !!open.trips && !listed,
    queryFn: () => client.trips.get(id),
    retry: false,
  });
  const alone = query.data && withEntries(query.data, entries);
  return { trip: listed ?? alone, error: listed ? null : (query.error ?? (open.trips ? null : open.error)) };
}

/** What other drivers said about the stops of a trip, by facility. */
export function useTips(trip: Trip | undefined) {
  const { client } = useApp().session;
  const allowed = can(useMe(), "trips.tips");
  return useQuery({
    queryKey: ["tips", trip?.id ?? ""],
    enabled: allowed && !!trip,
    staleTime: 5 * MINUTE,
    queryFn: async () => (await client.trips.tips(trip?.id ?? "")).items,
  }).data;
}

export interface News {
  id: string;
  number: string;
  /** Empty where the whole trip went. */
  changes: Change[];
  over?: "canceled" | "taken back" | "no longer yours";
}

/** What the office changed on trips the driver has already seen, until the driver says "Got it". */
export function useNews(): News[] {
  const { client } = useApp().session;
  const { trips } = useTrips();
  const seen = useSyncExternalStore(onSeen, readSeen);
  // A trip is known from when it is first shown after being dispatched.
  useEffect(() => {
    for (const trip of trips ?? [])
      if (isUnderWay(trip) && !readSeen()[trip.id]) setSeen(trip.id, look(trip));
  }, [trips]);
  const gone = trips ? Object.keys(seen).filter((id) => !trips.some((trip) => trip.id === id)) : [];
  const ended = useQueries({
    queries: gone.map((id) => ({
      queryKey: ["trips", "one", id],
      retry: false,
      queryFn: () => client.trips.get(id),
    })),
  });
  const closed = gone
    .filter((_, i) => ["delivered", "completed"].includes(ended[i]?.data?.status ?? ""))
    .join();
  useEffect(() => {
    // Run to its end: nothing to say.
    for (const id of closed.split(",").filter(Boolean)) setSeen(id, undefined);
  }, [closed]);
  const out: News[] = [];
  for (const trip of trips ?? []) {
    const was = seen[trip.id];
    if (!was) continue;
    if (trip.status === "assigned" || trip.status === "planned")
      out.push({ id: trip.id, number: trip.tripNumber, changes: [], over: "taken back" });
    else {
      const found = changes(was, look(trip));
      if (found.length) out.push({ id: trip.id, number: trip.tripNumber, changes: found });
    }
  }
  gone.forEach((id, i) => {
    const { data, error } = ended[i] ?? {};
    const number = seen[id]?.number ?? "";
    if (data?.status === "cancelled") out.push({ id, number, changes: [], over: "canceled" });
    else if (error instanceof OllieApiError && refused(error) && error.status !== 401)
      out.push({ id, number, changes: [], over: "no longer yours" });
  });
  return out;
}

/** The driver has read it. */
export function gotIt(news: News, trip: Trip | undefined) {
  setSeen(news.id, trip && isUnderWay(trip) ? look(trip) : undefined);
}
