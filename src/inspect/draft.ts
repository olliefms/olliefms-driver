import type { Entry } from "../outbox.js";
import type { Draft } from "./model.js";

// An inspection takes a quarter of an hour, with photos in between, for which a phone may close the app. So it is
// written down with every answer. Its photos are drafts of their own (scan/draft.ts), each inspection's apart.

const KEY = "olliefms-driver.inspection";
/** Each driver's apart. Versions before kept one for the phone, under KEY alone. */
const keyOf = (me: string) => `${KEY}:${me}`;
/** After the last answer. */
const LASTS = 12 * 60 * 60_000;

export const photosOf = (me: string, started?: number, unit = "", item = ""): string =>
  [me, "inspection", started, unit, item].filter(Boolean).join(" ");

/** The one under way, unless it is signed and only waits for room on the phone. */
export function keptInspection(me: string, entries: Entry[], now = Date.now()): Draft | undefined {
  try {
    const { owner, at, draft } = JSON.parse(
      localStorage.getItem(keyOf(me)) ?? localStorage.getItem(KEY) ?? "",
    ) as {
      owner: string;
      at: number;
      draft: Draft;
    };
    const signed = entries.some(
      ({ what }) => what.kind === "inspection" && what.draft.started === draft.started,
    );
    return owner === me && now - at < LASTS && !signed ? draft : undefined;
  } catch {
    return undefined;
  }
}

export function keepInspection(me: string, draft: Draft, at = Date.now()) {
  try {
    localStorage.setItem(keyOf(me), JSON.stringify({ owner: me, at, draft }));
  } catch {
    // No room. It is still on screen.
  }
}

/** This driver's, or everybody's where it isn't known who is leaving. */
export function forgetInspection(me?: string) {
  for (const key of Object.keys(localStorage))
    if (key === KEY || (me ? key === keyOf(me) : key.startsWith(`${KEY}:`))) localStorage.removeItem(key);
}
