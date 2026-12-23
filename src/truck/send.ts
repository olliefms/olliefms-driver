import { OllieApiError, type OllieClient } from "@olliefms/sdk";
import type { Entry, Outcome, Pages, What } from "../outbox.js";
import { isThat, sameUnit } from "./model.js";

type OfTruck = Extract<What, { kind: "hook" | "drop" | "defect" | "seen" }>;
export const isOfTruck = (what: What): what is OfTruck =>
  what.kind === "hook" || what.kind === "drop" || what.kind === "defect" || what.kind === "seen";

/** Sends what the driver did with the truck and its trailers. `forgotten`: the server no longer knows the key. */
export async function sendOfTruck(
  client: OllieClient,
  entry: Entry,
  what: OfTruck,
  forgotten: boolean,
  pages: () => Promise<Pages | undefined>,
): Promise<Outcome> {
  const { key: idempotencyKey } = entry;
  if (what.kind === "seen") {
    try {
      await client.me.acknowledgeDefect(what.defect, { idempotencyKey });
    } catch (e) {
      // Repaired meanwhile, or on equipment this driver left.
      if (!(e instanceof OllieApiError && e.status === 404)) throw e;
    }
    return "done";
  }
  if (what.kind === "defect") {
    const { on, category, description, unsafe } = what;
    const before = forgotten
      ? (await client.me.equipment()).defects?.find(
          (one) =>
            one.reportedBy === entry.owner &&
            one.description === description &&
            Date.parse(one.reportedAt) >= entry.at,
        )
      : undefined;
    const { id } =
      before ?? (await client.me.reportDefect({ ...on, category, description, unsafe }, { idempotencyKey }));
    // The photos can't come first: the server takes none that belong to nothing.
    return (await pages())?.length
      ? {
          next: {
            kind: "paper",
            type: "photo",
            label: `Photos of a defect, ${what.unit}`,
            note: null,
            defect: id,
          },
        }
      : "done";
  }
  // Read first, always: what was hooked may have changed since, here or in the office.
  const { truck, trailers } = await client.me.equipment();
  if (!truck) return { refused: "You're not in a truck. Ask dispatch to put you in one." };
  if (truck.id !== what.truck) return { refused: `You're in truck ${truck.unitNumber} now.` };
  const there = trailers.map(({ id }) => ({ trailerId: id }));
  if (what.kind === "drop") {
    const left = trailers.filter((one) => !isThat(one, what)).map(({ id }) => ({ trailerId: id }));
    if (left.length === there.length) return "done";
    await client.me.hookTrailers(
      { trailers: left, ...(what.facility ? { dropFacilityId: what.facility } : {}) },
      { idempotencyKey },
    );
    return "done";
  }
  const { trailer, unit } = what;
  const on = trailers.some((one) =>
    "trailerId" in trailer
      ? one.id === trailer.trailerId
      : // With an owner it may be another trailer of the same number. The server knows.
        !trailer.ownerName && sameUnit(one.unitNumber, unit),
  );
  if (!on) await client.me.hookTrailers({ trailers: [...there, trailer] }, { idempotencyKey });
  return "done";
}
