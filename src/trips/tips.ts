import type { Result } from "@olliefms/sdk";
import type { TipAnswer, TipTopic } from "../outbox.js";
import { DAY } from "../time.js";
import type { Stop, Trip } from "./model.js";

export type Tip = Result<"trips.tips">["items"][number]["tips"][number];

export const TOPIC: Record<TipTopic, string> = {
  hazard: "Hazard",
  entrance: "Entrance",
  check_in: "Check-in",
  waiting: "Waiting",
  backing: "Backing",
  restroom: "Restroom",
  overnight_parking: "Overnight parking",
  lumper: "Lumper",
  scale: "Scale",
  safety_gear: "Safety gear",
  other: "Other",
};

export const ANSWER: Record<TipAnswer, string> = {
  on_site: "On site",
  nearby: "Nearby",
  none: "None",
  easy: "Easy",
  tight: "Tight",
  blind_side: "Blind side",
  inside: "Inside",
  portable: "Portable",
  yes: "Yes",
  ask_first: "Ask first",
  no: "No",
  required: "Required",
  optional: "Optional",
};

/** "Ask first. Lot closes at 10." */
export const answerOf = ({ answer, text }: Pick<Tip, "answer" | "text">): string =>
  [answer && ANSWER[answer], text].filter(Boolean).join(". ");

/** The quick answers a topic takes. The others are told in words. */
export const ANSWERS: Partial<Record<TipTopic, TipAnswer[]>> = {
  waiting: ["on_site", "nearby", "none"],
  backing: ["easy", "tight", "blind_side"],
  restroom: ["inside", "portable", "none"],
  overnight_parking: ["yes", "ask_first", "no"],
  lumper: ["required", "optional", "none"],
  scale: ["yes", "no"],
};

const MONTH = 30 * DAY;
/** The server takes tips from a driver who was sent there, for a month after. */
export function mayTell(trip: Trip, stop: Stop, now = Date.now()): boolean {
  if (!stop.facility || !trip.dispatch || (stop.skipped && !stop.actualArrival)) return false;
  const left =
    stop.actualDeparture ??
    stop.actualArrival ??
    trip.completion?.completedAt ??
    trip.cancellation?.cancelledAt;
  return !left || now - Date.parse(left) < MONTH;
}
