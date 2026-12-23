import { OllieApiError, type OllieClient } from "@olliefms/sdk";
import type { QueryClient } from "@tanstack/react-query";
import type { Entry, Outcome } from "./outbox.js";
import { plain } from "./problem.js";
import { refused } from "./save.js";
import { DAY, MINUTE, when } from "./time.js";
import type { Trip } from "./trips/model.js";

/** The server remembers a request's key for a day. */
const REMEMBERED = DAY - 10 * MINUTE;

const alike = (a: string | null, b: string | null) =>
  a === b || (!!a && !!b && Math.abs(Date.parse(a) - Date.parse(b)) < 1_000);

/** Puts a trip the server just gave where the pages read it, over any list still on its way. */
async function show(queries: QueryClient, trip: Trip) {
  await queries.cancelQueries({ queryKey: ["trips"] });
  queries.setQueryData(["trips", "one", trip.id], trip);
  queries.setQueryData<Trip[]>(["trips", "open"], (was) =>
    was?.map((one) => (one.id === trip.id ? trip : one)),
  );
}

/** Sends one entry, and says what became of it. */
export async function sendEntry(client: OllieClient, queries: QueryClient, entry: Entry): Promise<Outcome> {
  const { what, trip, stop, key: idempotencyKey } = entry;
  try {
    if (what.kind === "delay") {
      if (entry.tried && Date.now() - entry.at > REMEMBERED)
        return { refused: "It may have been sent already. Check with dispatch." };
      await client.checkCalls.create(
        trip,
        {
          status: "delayed",
          delayReason: what.reason,
          notes: what.notes,
          tripStopId: stop,
          recordedAt: new Date(entry.at).toISOString(),
          // An ETA that has passed on its way here would only mislead.
          ...(what.eta && Date.parse(what.eta) > Date.now() ? { eta: what.eta } : {}),
        },
        { idempotencyKey },
      );
    } else {
      // Read first, always: the page the driver pressed on may have been hours old.
      const now = await client.trips.get(trip);
      const there = now.stops?.find(({ id }) => id === stop);
      if (!there) return entry.undone ? "done" : { refused: "This stop is no longer on the trip." };
      const has = there[what.field];
      const source = what.field === "actualArrival" ? there.arrivalSource : there.departureSource;
      if (entry.undone ? !alike(has, what.to) : alike(has, what.to)) {
        await show(queries, now);
        return "done";
      }
      // A person's time is not written over by an older one. The truck's own is.
      if (!entry.undone && has && source === "manual" && !alike(has, what.was)) {
        await show(queries, now);
        return { refused: `Someone else has entered ${when(has, entry.timezone)}.`, saw: has };
      }
      const to = entry.undone ? what.was : what.to;
      await show(
        queries,
        await client.trips.updateStop(trip, stop, { [what.field]: to }, { idempotencyKey }),
      );
    }
    queries.invalidateQueries({ queryKey: ["trips"] });
    return "done";
  } catch (e) {
    if (e instanceof OllieApiError && (e.status === 404 || e.code === "not-found"))
      return { refused: "This trip is no longer yours." };
    // A sign-in that ended is no answer about the entry.
    if (e instanceof Error && refused(e) && !(e instanceof OllieApiError && e.status === 401)) {
      queries.invalidateQueries({ queryKey: ["trips"] });
      return { refused: plain(e) };
    }
    return "later";
  }
}
