import { OllieApiError, type OllieClient, type Result } from "@olliefms/sdk";
import type { QueryClient } from "@tanstack/react-query";
import type { Left } from "./hours/model.js";
import { isOfInspection, sendOfInspection } from "./inspect/send.js";
import type { Entry, Outcome, Pages, Paper } from "./outbox.js";
import { plain } from "./problem.js";
import { refused } from "./save.js";
import { DAY, MINUTE, when } from "./time.js";
import { isUnderWay, type Trip } from "./trips/model.js";
import type { Item } from "./trips/news.js";
import type { Tip } from "./trips/tips.js";
import type { Equipment } from "./truck/model.js";
import { isOfTruck, sendOfTruck } from "./truck/send.js";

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

/** Until the server is asked again, what it was just given is what is left. Not over newer hours from elsewhere. */
function showHours(queries: QueryClient, entered: Result<"hos.hours.create">, answer = false) {
  const { asOf, driverId, driveMinutes, windowMinutes, cycleMinutes } = entered;
  const was = queries.getQueryData<Left | null>(["hours", "left"]);
  if (was?.entered && Date.parse(was.entered.asOf) > Date.parse(asOf)) return;
  const breakMinutes = entered.breakMinutes ?? 0;
  const drivableMinutes = Math.min(driveMinutes, windowMinutes, cycleMinutes, breakMinutes);
  queries.setQueryData<Left>(
    ["hours", "left"],
    {
      driver: was?.driver ?? { id: driverId, name: "" },
      entered,
      // An answer is about a time that is over, and the truck may have driven since.
      now: answer ? null : { driveMinutes, windowMinutes, cycleMinutes, breakMinutes, drivableMinutes },
      unusable: null,
    },
    { updatedAt: Date.parse(asOf) },
  );
}

/** The server gives the trip under way whatever the driver hooks or drops. The trip itself may not be read soon. */
function showPulled(queries: QueryClient, before: Equipment | undefined, now: Equipment | undefined) {
  const ids = (one: Equipment | undefined) => one?.trailers.map(({ id }) => id).join();
  if (!now?.truck || ids(before) === ids(now)) return;
  const trailers = now.trailers.map(({ id, unitNumber }) => ({ id, unitNumber }));
  queries.setQueryData<Trip[]>(["trips", "open"], (was) =>
    was?.map((one) => (isUnderWay(one) && one.truck?.id === now.truck?.id ? { ...one, trailers } : one)),
  );
}

const next = (day: string, by: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + by * DAY).toISOString().slice(0, 10);

/** Whether a defect has photos from this person already. The office may have added some too. */
async function hasPhotos(client: OllieClient, defect: string, { owner, at }: Entry): Promise<boolean> {
  try {
    for (const id of (await client.me.getDefect(defect)).documentIds) {
      const { uploadedBy, createdAt } = await client.documents.get(id);
      if (uploadedBy === owner && Date.parse(createdAt) >= at) return true;
    }
  } catch (e) {
    // It can't be read once its trailer is off the truck. Photos sent twice are better than none.
    if (!(e instanceof OllieApiError && e.status === 404)) throw e;
  }
  return false;
}

/** Sends a paper, a step at a time: the receipt it proves, its pages, and the word that it is sent back. */
async function sendPaper(
  client: OllieClient,
  entry: Entry,
  what: Paper,
  pages: () => Promise<Pages | undefined>,
): Promise<Outcome> {
  const { key: idempotencyKey, stop } = entry;
  const { receipt, expense, defect, again, note } = what;
  const forgotten = entry.tried && Date.now() - entry.at > REMEMBERED;
  if (receipt && !expense) {
    const { category, amount, paidBy, vendor, on, gallons, fuel, state } = receipt;
    if (forgotten) {
      // Money must not be asked for twice. One that got through before has no paper yet.
      const day = on ?? new Date(entry.at).toISOString().slice(0, 10);
      const near = client.expenses.listAll({ from: next(day, -1), to: next(day, 1), limit: 100 });
      for await (const one of near)
        if (
          !one.documentIds.length &&
          one.submittedBy === entry.owner &&
          one.category === category &&
          one.amount === amount &&
          one.vendor === vendor
        )
          return { next: { ...what, expense: one.id } };
    }
    const made = await client.expenses.create(
      {
        category,
        amount,
        paidBy,
        vendor,
        notes: note,
        // With the moment, the server finds the truck, and the trip where the driver named no stop.
        ...(entry.trip ? { tripId: entry.trip } : {}),
        ...(on ? { incurredOn: on } : { incurredAt: new Date(entry.at).toISOString() }),
        ...(gallons ? { quantity: gallons, unit: "gal" } : {}),
        ...(fuel ? { fuelType: fuel } : {}),
        ...(state ? { jurisdiction: state } : {}),
      },
      { idempotencyKey },
    );
    return { next: { ...what, expense: made.id } };
  }
  if (!what.uploaded) {
    const data = await pages();
    if (!data?.length) return { refused: "The photos are no longer on this phone. Scan it again." };
    if (forgotten && !again) {
      const there = expense
        ? (await client.expenses.get(expense)).documentIds.length > 0
        : defect
          ? await hasPhotos(client, defect, entry)
          : (await client.documents.list({ tripStopId: stop, type: what.type, limit: 100 })).items.some(
              (one) =>
                one.uploadedBy === entry.owner &&
                one.pages.length === data.length &&
                Date.parse(one.createdAt) >= entry.at,
            );
      if (there) return "done";
    }
    const links = [
      ...(stop ? [{ kind: "tripStop" as const, id: stop }] : []),
      ...(expense ? [{ kind: "expense" as const, id: expense }] : []),
      ...(defect ? [{ kind: "defect" as const, id: defect }] : []),
    ];
    await client.documents.create(
      { metadata: { type: what.type, notes: expense ? null : note, links }, pages: data },
      { idempotencyKey },
    );
    return again ? { next: { ...what, uploaded: true } } : "done";
  }
  if (again && expense) {
    const { status, notes } = await client.expenses.get(expense);
    // It was sent back already.
    if (status === "submitted") return "done";
    if (status !== "rejected") return { refused: "The office has decided on this receipt again meanwhile." };
    if (again.amount === null) await client.expenses.resubmit(expense, { note }, { idempotencyKey });
    else
      await client.expenses.update(
        expense,
        { amount: again.amount, ...(note ? { notes: notes ? `${notes}. ${note}` : note } : {}) },
        { idempotencyKey },
      );
  }
  return "done";
}

/** Sends one entry, and says what became of it. */
export async function sendEntry(
  client: OllieClient,
  queries: QueryClient,
  entry: Entry,
  pages: () => Promise<Pages | undefined> = async () => undefined,
): Promise<Outcome> {
  const { what, trip, stop, key: idempotencyKey } = entry;
  try {
    if (what.kind === "paper") {
      const outcome = await sendPaper(client, entry, what, pages);
      if (outcome === "done") {
        queries.invalidateQueries({ queryKey: ["papers"] });
        queries.invalidateQueries({ queryKey: ["receipts"] });
      }
      return outcome;
    }
    if (what.kind === "got") {
      const { items } = await client.me.confirmTrip(trip, { version: what.version });
      await queries.cancelQueries({ queryKey: ["trips", "changes"] });
      // What was changed meanwhile still waits.
      queries.setQueryData<Item[]>(["trips", "changes"], (was) => [
        ...(was ?? []).filter(({ tripId }) => tripId !== trip),
        ...items.filter(({ tripId }) => tripId === trip),
      ]);
      queries.invalidateQueries({ queryKey: ["trips"] });
      return "done";
    }
    if (what.kind === "hours") {
      showHours(queries, await client.hos.hours.create(what.hours, { idempotencyKey }), what.answer);
      // The entry doesn't wait for these, and with no signal by now they may never come.
      queries.invalidateQueries({ queryKey: ["hours", "left"] });
      queries.resetQueries({ queryKey: ["hours", "plan"] });
      return "done";
    }
    if (isOfInspection(what)) {
      const forgotten = !!entry.tried && Date.now() - entry.at > REMEMBERED;
      const outcome = await sendOfInspection(
        client,
        entry,
        what,
        pages,
        async (defect) => forgotten && (await hasPhotos(client, defect, entry)),
      );
      await queries.invalidateQueries({ queryKey: ["truck"] });
      return outcome;
    }
    if (isOfTruck(what)) {
      const forgotten = !!entry.tried && Date.now() - entry.at > REMEMBERED;
      const outcome = await sendOfTruck(client, entry, what, forgotten, pages);
      // Waited for: until they are read again, the page only knows of it from this entry.
      const pulled = () => queries.getQueryData<Equipment>(["truck", "equipment"]);
      const before = pulled();
      await queries.invalidateQueries({ queryKey: ["truck"] });
      showPulled(queries, before, pulled());
      await queries.invalidateQueries({ queryKey: ["trips"] });
      return outcome;
    }
    if (what.kind === "tip") {
      const { topic, answer, text } = what;
      if (entry.tried && Date.now() - entry.at > REMEMBERED) {
        const places = (await client.trips.tips(trip)).items.filter(({ stopIds }) => stopIds.includes(stop));
        const same = (tip: Tip) =>
          tip.mine &&
          tip.topic === topic &&
          tip.answer === answer &&
          tip.text === text &&
          // Not one from an earlier visit, which this says again.
          Date.parse(tip.lastConfirmedAt) >= entry.at;
        if (places.some(({ tips }) => tips.some(same))) return "done";
      }
      await client.trips.leaveTip(trip, stop, { topic, answer, text }, { idempotencyKey });
      queries.invalidateQueries({ queryKey: ["tips"] });
      return "done";
    }
    if (what.kind === "vote") {
      await client.trips.voteOnTip(trip, stop, what.tip, { verdict: what.verdict }, { idempotencyKey });
      queries.invalidateQueries({ queryKey: ["tips"] });
      return "done";
    }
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
    } else if (what.kind !== "time") {
      // Made by a newer version of the app, in another tab. That one can send it.
      return "later";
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
    // A stop reached or left says something about a rest.
    queries.invalidateQueries({ queryKey: ["hours"] });
    return "done";
  } catch (e) {
    const missing = e instanceof OllieApiError && (e.status === 404 || e.code === "not-found");
    if (missing && what.kind === "vote") {
      const there = await client.trips.tips(trip).catch((e) => (e instanceof OllieApiError ? undefined : e));
      if (there instanceof Error) return "later";
      // The tip was taken away meanwhile, so nobody needs to know what this driver thinks of it.
      if (there?.items.some(({ stopIds }: { stopIds: string[] }) => stopIds.includes(stop))) {
        queries.invalidateQueries({ queryKey: ["tips"] });
        return "done";
      }
    }
    if (e instanceof OllieApiError && e.code === "feature-off") {
      // So that the app stops offering it.
      queries.invalidateQueries({ queryKey: ["me"] });
      // Nobody waits for these.
      if (what.kind === "seen" || what.kind === "vote") return "done";
    }
    // Whoever was never sent that trip has nothing to confirm, and nobody waits for it.
    if (missing && what.kind === "got") {
      queries.setQueryData<Item[]>(["trips", "changes"], (was) =>
        was?.filter(({ tripId }) => tripId !== trip),
      );
      return "done";
    }
    if (missing && trip)
      return {
        refused:
          what.kind === "paper" && what.expense
            ? "This receipt is no longer there."
            : "This trip is no longer yours.",
      };
    // A sign-in that ended is no answer about the entry.
    if (e instanceof Error && refused(e) && !(e instanceof OllieApiError && e.status === 401)) {
      queries.invalidateQueries({ queryKey: ["trips"] });
      const limit = what.kind === "hours" && /limit is (\d+) minutes/.exec(e.message)?.[1];
      if (limit) return { refused: `Your company's cycle is ${Number(limit) / 60} hours. Enter them again.` };
      return { refused: plain(e) };
    }
    return "later";
  }
}
