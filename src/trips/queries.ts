import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { useApp, useEntries, useMe, useNow } from "../context.js";
import { can } from "../may.js";
import { MINUTE } from "../time.js";
import { inOrder, OPEN, type Trip, withEntries } from "./model.js";
import { type News, newsOf, unconfirmed } from "./news.js";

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
  const { data } = useQuery({
    queryKey: ["tips", trip?.id ?? ""],
    enabled: allowed && !!trip,
    staleTime: 5 * MINUTE,
    queryFn: async () => (await client.trips.tips(trip?.id ?? "")).items,
  });
  // The phone may still have some from before they were switched off.
  return allowed ? data : undefined;
}

/** What the office changed on the driver's trips, until the driver says "Got it", which may not be sent yet. */
export function useNews(): { news: News[]; known: boolean; error: Error | null } {
  const { client } = useApp().session;
  const { trips } = useTrips();
  const entries = useEntries();
  const now = useNow();
  const { data, error } = useQuery({
    queryKey: ["trips", "changes"],
    enabled: can(useMe(), "me.tripChanges"),
    refetchInterval: MINUTE,
    queryFn: async () => (await client.me.tripChanges()).items,
  });
  const news = unconfirmed(data ?? [], entries).map((item) =>
    newsOf(
      item,
      trips?.find(({ id }) => id === item.tripId),
      now,
    ),
  );
  return { news, known: data !== undefined, error };
}
