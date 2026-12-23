import type { Result } from "@olliefms/sdk";

export type Tip = Result<"trips.tips">["items"][number]["tips"][number];

export const TOPIC: Record<Tip["topic"], string> = {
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

const ANSWER: Record<NonNullable<Tip["answer"]>, string> = {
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
