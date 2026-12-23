import type { Paper, PaperType, Receipt } from "../outbox.js";
import type { Stop, Trip } from "../trips/model.js";
import { isUnderWay, running } from "../trips/model.js";

export type Kind = "pod" | "bol" | "lumper" | "fuel" | "receipt" | "photo" | "other";

export const KINDS: [Kind, string][] = [
  ["pod", "POD"],
  ["bol", "BOL"],
  ["lumper", "Lumper"],
  ["fuel", "Fuel"],
  ["receipt", "Other receipt"],
  ["photo", "Photo"],
  ["other", "Other paper"],
];
export const isReceipt = (kind: Kind): boolean => ["lumper", "fuel", "receipt"].includes(kind);
/** A lumper is paid at a stop, and its receipt can back the invoice. Fuel and tolls belong to the road. */
export const hasStop = (kind: Kind): boolean => kind !== "fuel" && kind !== "receipt";

type Category = Receipt["category"];
/** What an "other receipt" can be for, and the type of paper that makes it. */
export const CATEGORIES: [Category, string, PaperType][] = [
  ["scale", "Scale", "scale_ticket"],
  ["toll", "Toll", "toll_receipt"],
  ["parking", "Parking", "parking_receipt"],
  ["repair", "Repair", "receipt"],
  ["parts", "Parts", "receipt"],
  ["supplies", "Supplies", "receipt"],
  ["wash", "Wash", "receipt"],
  ["other", "Other", "receipt"],
];

export function paperOf(kind: Kind, category: Category): { type: PaperType; label: string } {
  if (kind === "lumper") return { type: "lumper_receipt", label: "Lumper" };
  if (kind === "fuel") return { type: "fuel_receipt", label: "Fuel" };
  if (kind === "receipt") {
    const [, label, type] = CATEGORIES.find(([value]) => value === category) ?? ["", "Receipt", "receipt"];
    return { type: type as PaperType, label };
  }
  return { type: kind, label: KINDS.find(([value]) => value === kind)?.[1] ?? "" };
}

/** Back from what was sent to what the driver chose. */
export function kindOfPaper({ type, receipt }: Paper): Kind {
  if (receipt)
    return receipt.category === "lumper" || receipt.category === "fuel" ? receipt.category : "receipt";
  return KINDS.find(([value]) => value === type)?.[0] ?? "other";
}

const NAMES: Record<string, string> = {
  pod: "POD",
  bol: "BOL",
  lumper_receipt: "Lumper receipt",
  fuel_receipt: "Fuel receipt",
  scale_ticket: "Scale ticket",
  toll_receipt: "Toll receipt",
  parking_receipt: "Parking receipt",
  receipt: "Receipt",
  photo: "Photo",
};
export const nameOf = (type: string): string => NAMES[type] ?? "Paper";

export interface Place {
  trip: Trip;
  stop: Stop;
}

/** The stops a paper can be about: of the trip being run first, then of the one just finished. */
export const places = (current: Trip | undefined, last: Trip | undefined): Place[] =>
  [current, last].flatMap((trip) => (trip ? running(trip).map((stop) => ({ trip, stop })) : []));

/** Where the driver is, or was last: nearly always where the paper comes from. */
export function likely(all: Place[]): Place | undefined {
  const been = all.filter(({ stop }) => stop.actualArrival);
  const here = been.sort(
    (a, b) => Date.parse(b.stop.actualArrival ?? "") - Date.parse(a.stop.actualArrival ?? ""),
  );
  return here[0] ?? all.find(({ trip }) => isUnderWay(trip)) ?? all[0];
}

export function likelyKind(place: Place | undefined): Kind {
  if (!place) return "receipt";
  if (place.stop.type === "delivery") return "pod";
  return place.stop.type === "fuel" ? "fuel" : "bol";
}

/** The stop a kind of paper is most likely from: a POD photographed before pressing Arrive is no pickup's. */
export function placeFor(kind: Kind, guess: Place | undefined, all: Place[]): Place | undefined {
  if (kind !== "pod" || !guess || guess.stop.type !== "pickup") return guess;
  const stops = all.filter(({ trip }) => trip.id === guess.trip.id);
  return stops.slice(stops.indexOf(guess)).find(({ stop }) => stop.type === "delivery") ?? guess;
}
