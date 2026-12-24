import type { Result } from "@olliefms/sdk";
import type { Entry, What } from "../outbox.js";
import { MINUTE } from "../time.js";

export type Left = Result<"hos.available">["items"][number];
export type Plan = Result<"trips.hoursPlan">;
export type NewHours = Extract<What, { kind: "hours" }>["hours"];
export type Status = NewHours["status"];

export const STATUS: Record<Status, string> = {
  driving: "Driving",
  on_duty: "On duty",
  off_duty: "Off duty",
  sleeper: "Sleeper",
};
export const isResting = (status: Status): boolean => status === "off_duty" || status === "sleeper";

/** The most each clock can hold: 11, 14 and 70 hours, and 8 to the next break. */
export const MOST = { drive: 660, shift: 840, cycle: 4_200, break: 480 };

interface Time {
  from: string;
  to: string;
}
/** What the truck's positions added since the hours were entered. Servers before bf5e619 don't say. */
export interface Estimate {
  seenAt: string;
  /** Counted as 10 hours off duty, though nobody said so. */
  rests: Time[];
  /** The time parked to ask the driver about, with what to enter for either answer. */
  parked: {
    from: string;
    /** Null while it is still parked. */
    to: string | null;
    counted: "rest" | "unconfirmed" | "short";
    ifOffDuty: NewHours;
    ifOnDuty: NewHours;
  } | null;
}
export const estimateOf = (left: Left | undefined): Estimate | undefined =>
  (left as { estimate?: Estimate | null } | undefined)?.estimate ?? undefined;

export interface Question {
  /** Every time the answer is about: it also settles the rests before the last. */
  times: Time[];
  still: boolean;
  offDuty: NewHours;
  onDuty: NewHours;
}
/**
 * Whether to ask if the driver was off duty. Not under 10 hours: a driver who has just gone off duty would say yes for
 * the unloading before it as well. Nor whether a truck still stands that nobody has looked at since `readAt`.
 */
export function questionOf(
  estimate: Estimate | undefined,
  readAt: number,
  now: number,
): Question | undefined {
  const parked = estimate?.parked;
  if (!parked || parked.counted === "short" || (!parked.to && !isFresh({ at: readAt }, now)))
    return undefined;
  const { from, to, ifOffDuty, ifOnDuty } = parked;
  const before = estimate.rests.filter((one) => Date.parse(one.from) < Date.parse(from));
  return {
    times: [...before, { from, to: to ?? ifOffDuty.asOf }],
    still: !to,
    offDuty: ifOffDuty,
    onDuty: ifOnDuty,
  };
}

/** What a driver has left, as the page shows it. Minutes. */
export interface Hours {
  status: Status;
  drive: number;
  shift: number;
  cycle: number;
  /** When the driver, or somebody for them, entered it. */
  asOf: string;
  restingSince: string | null;
  /** When the figures were so. They run down from then. */
  at: number;
  /** Carried on by the truck's positions since. */
  estimate?: Estimate | undefined;
}

/** The newest hours entered: the server's, or some that wait to be sent. */
export function hoursOf(left: Left | undefined, readAt: number, entries: Entry[]): Hours | undefined {
  const waiting = entries.findLast(({ what, problem }) => what.kind === "hours" && !problem)?.what;
  const known = left?.entered ? Date.parse(left.entered.asOf) : 0;
  if (waiting?.kind === "hours" && Date.parse(waiting.hours.asOf) >= known) {
    if (waiting.answer) return undefined;
    const { status, driveMinutes, windowMinutes, cycleMinutes, asOf, restingSince } = waiting.hours;
    return {
      status,
      drive: driveMinutes,
      shift: windowMinutes,
      cycle: cycleMinutes,
      asOf,
      restingSince: restingSince ?? null,
      at: Date.parse(asOf),
    };
  }
  if (!left?.now || !left.entered) return undefined;
  const { driveMinutes, windowMinutes, cycleMinutes } = left.now;
  const { status, asOf, restingSince } = left.entered;
  return {
    status,
    drive: driveMinutes,
    shift: windowMinutes,
    cycle: cycleMinutes,
    asOf,
    restingSince,
    at: readAt,
    estimate: estimateOf(left),
  };
}

/** Figures older than this are not to be planned with unseen. */
export const LASTS = 15 * MINUTE;

/** Without signal the figures stop counting, and soon say more than there is. */
export const isFresh = ({ at }: Pick<Hours, "at">, now: number): boolean => Math.abs(now - at) < LASTS;

/** "6" hours and "45" minutes as 405, or undefined where they are no such time within the clock. */
export function minutesOf(hours: string, minutes: string, most: number): number | undefined {
  if (!/^\d{1,2}$/.test(hours) || !/^\d{0,2}$/.test(minutes) || Number(minutes) > 59) return undefined;
  const all = Number(hours) * 60 + Number(minutes);
  return all <= most ? all : undefined;
}

const RESTS: Partial<Record<Plan["events"][number]["type"], string>> = {
  break: "30 min break",
  rest: "10 h rest",
  split_rest: "Split rest",
  restart: "34 h restart",
  recap: "Wait for cycle hours",
};
/** The breaks, rests and stops ahead in a plan, in the order they come. A stop's time is on the stop's own clock. */
export function aheadOf({ events, stops }: Plan, zones: { id: string; timezone: string }[]) {
  const rests = events.flatMap(({ type, from, to }) => {
    const name = RESTS[type];
    return name ? [{ name, from, to, late: 0, timezone: undefined }] : [];
  });
  const reached = stops.map(({ name, arriveAt, lateMinutes, tripStopId }) => ({
    name: name ?? "Stop",
    from: arriveAt,
    to: null,
    late: lateMinutes,
    timezone: zones.find(({ id }) => id === tripStopId)?.timezone,
  }));
  return [...rests, ...reached].sort((a, b) => Date.parse(a.from) - Date.parse(b.from));
}
