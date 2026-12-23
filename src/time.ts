// The server gives a stop's times in the stop's own zone, and that is how people
// who run trucks speak of them. A zone is named only where it isn't the reader's.

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

export const device = Intl.DateTimeFormat().resolvedOptions().timeZone;
/** The reader's zone: the one they chose for themselves, else this device's. */
export let here = device;
export function setHere(zone: string | null | undefined) {
  here = device;
  try {
    if (zone) here = new Intl.DateTimeFormat("en-US", { timeZone: zone }).resolvedOptions().timeZone;
  } catch {
    // A zone this browser has never heard of.
  }
}

const part = (at: Date, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-US", options).format(at);

const wall = (at: Date, timeZone: string) =>
  part(at, { timeZone, dateStyle: "short", timeStyle: "short", hourCycle: "h23" });

/** "2:35 pm", or "2:35 pm CST" when a clock on the reader's wall says something else. */
export function clock(iso: string | number, timeZone = here): string {
  const at = new Date(iso);
  const time = part(at, { timeZone, hour: "numeric", minute: "2-digit" }).toLowerCase();
  if (wall(at, timeZone) === wall(at, here)) return time;
  return `${time} ${zoneName(at, timeZone)}`;
}

/** "CST" */
export const zoneName = (at: Date | number, timeZone = here): string =>
  new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "short" })
    .formatToParts(at)
    .find((p) => p.type === "timeZoneName")?.value ?? timeZone;

/** The calendar day of a moment in a zone, as YYYY-MM-DD. */
export const dayOf = (at: string | number, timeZone = here): string =>
  new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(
    new Date(at),
  );

/** The day so many after another, both YYYY-MM-DD. */
export const addDays = (day: string, count: number): string =>
  new Date(Date.parse(`${day}T12:00:00Z`) + count * DAY).toISOString().slice(0, 10);

/** The moment a day starts on the reader's clock. */
export const midnight = (day: string): number => momentOf(day, "00:00", here);

/** "Tue, Dec 22" */
export const dayName = (day: string): string =>
  part(new Date(`${day}T12:00:00Z`), { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });

/** A day, with its year unless that is this one. */
export const dayFull = (day: string, today: string): string =>
  day.slice(0, 4) === today.slice(0, 4) ? dayName(day) : `${dayName(day)} ${day.slice(0, 4)}`;

/** Whole days from one day to another, both YYYY-MM-DD. */
export const daysBetween = (from: string, to: string): number =>
  Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / DAY);
export const days = (count: number): string => `${count} day${count === 1 ? "" : "s"}`;

/** The time, with its day unless that is today: "Thu 8:00 am" within the week, else the date too. */
export function when(iso: string | number, timeZone = here, now = Date.now()): string {
  const day = dayOf(iso, timeZone);
  const today = dayOf(now, timeZone);
  if (day === today) return clock(iso, timeZone);
  if (Math.abs(daysBetween(today, day)) < 7) return `${dayName(day).slice(0, 3)} ${clock(iso, timeZone)}`;
  const year = day.slice(0, 4) === today.slice(0, 4) ? "" : ` ${day.slice(0, 4)}`;
  return `${dayName(day)}${year}, ${clock(iso, timeZone)}`;
}

/** "35 min", "4h", "4h 10m" */
export function duration(minutes: number): string {
  const whole = Math.max(0, Math.round(minutes));
  if (whole < 60) return `${whole} min`;
  if (whole >= 100 * 60) return `${Math.round(whole / 1440)} days`;
  return whole % 60 ? `${Math.floor(whole / 60)}h ${whole % 60}m` : `${whole / 60}h`;
}

/** "just now", "12 min ago" */
export const ago = (iso: string, now = Date.now()): string => {
  const minutes = (now - Date.parse(iso)) / MINUTE;
  return minutes < 1 ? "just now" : `${duration(minutes)} ago`;
};

/** The value of a datetime-local box for a moment, on a zone's clock. */
export const boxValue = (at: number, timeZone: string): string =>
  `${dayOf(at, timeZone)}T${part(new Date(at), { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}`;

/** The moment a zone's clock shows a day and a time, such as "2026-12-22" and "09:30". */
export function momentOf(day: string, time: string, timeZone: string): number {
  const shown = Date.parse(`${day}T${time}Z`);
  let at = shown;
  // Twice, because the first guess can fall on the other side of a clock change.
  for (let i = 0; i < 2; i += 1) at += shown - Date.parse(`${boxValue(at, timeZone)}Z`);
  return at;
}

/** The last time before now that a zone's clock showed it: twice in the night the clocks go back. */
export function lastMomentOf(day: string, time: string, timeZone: string, now = Date.now()): number {
  const first = momentOf(day, time, timeZone);
  const second = first + HOUR;
  return second <= now && boxValue(second, timeZone) === `${day}T${time}` ? second : first;
}
