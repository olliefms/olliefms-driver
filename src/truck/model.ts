import type { Result } from "@olliefms/sdk";
import type { DefectCategory, Entry } from "../outbox.js";

export type Equipment = Result<"me.equipment">;
type Hooked = Equipment["trailers"][number];
export type Defect = NonNullable<Equipment["defects"]>[number];
export type Due = NonNullable<Equipment["due"]>[number];

/** A trailer on the truck. One hooked by its number has no id until the server has it. */
export type Trailer = Pick<Hooked, "unitNumber" | "outOfService" | "outOfServiceReason"> & {
  id: string | null;
  type: string | null;
};
export type Truck = Omit<Equipment, "trailers"> & { trailers: Trailer[] };

export const TRAILER: Record<string, string> = {
  dry_van: "Dry van",
  reefer: "Reefer",
  flatbed: "Flatbed",
  step_deck: "Step deck",
  double_drop: "Double drop",
  conestoga: "Conestoga",
  tanker: "Tanker",
  hopper: "Hopper",
  dump: "Dump",
  container_chassis: "Container chassis",
  car_hauler: "Car hauler",
  other: "Other",
};

export const DEFECTS: [DefectCategory, string][] = [
  ["tires", "Tires"],
  ["brakes", "Brakes"],
  ["electrical", "Electrical"],
  ["engine", "Engine"],
  ["body", "Body"],
  ["reefer", "Reefer"],
  ["other", "Other"],
];
export const defectName = (category: DefectCategory): string =>
  DEFECTS.find(([value]) => value === category)?.[1] ?? "Maintenance";

export const sameUnit = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The truck as it is with what the driver entered and the server doesn't have yet. */
export function withWaiting(equipment: Equipment, entries: Entry[]): Truck {
  let trailers: Trailer[] = equipment.trailers;
  for (const { what, problem } of entries) {
    if (problem) continue;
    if (what.kind === "hook" && what.truck === equipment.truck?.id) {
      const { trailer, unit, type } = what;
      const id = "trailerId" in trailer ? trailer.trailerId : null;
      if (!trailers.some((one) => (id && one.id ? one.id === id : sameUnit(one.unitNumber, unit))))
        trailers = [
          ...trailers,
          { id, unitNumber: unit, type, outOfService: false, outOfServiceReason: null },
        ];
    }
    if (what.kind === "drop" && what.truck === equipment.truck?.id)
      trailers = trailers.filter((one) => !isThat(one, what));
  }
  return { ...equipment, trailers };
}

/** Whether a trailer is the one that was dropped, by its id where both have one. */
export const isThat = (
  one: { id: string | null; unitNumber: string },
  { trailer, unit }: { trailer: string | null; unit: string },
): boolean => (trailer && one.id ? one.id === trailer : sameUnit(one.unitNumber, unit));

/** The defects this driver has to look at before driving: not their own, and not seen by them yet. */
export function unseen(truck: Truck | undefined, me: { id: string }, entries: Entry[]): Defect[] {
  const waiting = new Set(entries.map(({ what }) => what.kind === "seen" && what.defect));
  return (truck?.defects ?? []).filter(
    (one) =>
      one.reportedBy !== me.id &&
      !waiting.has(one.id) &&
      !one.acknowledgements.some(({ principalId }) => principalId === me.id),
  );
}

export function dueWords({ dueOn, daysLeft, milesLeft }: Due): string {
  const parts = [
    milesLeft !== null &&
      (milesLeft < 0
        ? `${Math.round(-milesLeft).toLocaleString("en-US")} mi over`
        : `In ${Math.round(milesLeft).toLocaleString("en-US")} mi`),
    daysLeft !== null &&
      dueOn !== null &&
      (daysLeft < 0 ? `Due ${dayWords(dueOn)}` : `By ${dayWords(dueOn)}`),
  ].filter(Boolean);
  return parts.join(", ") || "Due";
}

/** "Mar 4, 2027" for a day that has no time of day. */
export const dayWords = (day: string): string =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
