import type { Draft } from "./model.js";

// An inspection takes a quarter of an hour, with photos in between, for which a phone may close the app. So it is
// written down with every answer. Its photos are drafts of their own (scan/draft.ts).

const KEY = "olliefms-driver.inspection";
const LASTS = 12 * 60 * 60_000;

export const photosOf = (me: string, unit = "", item = ""): string =>
  [me, "inspection", unit, item].filter(Boolean).join(" ");

export function keptInspection(me: string, now = Date.now()): Draft | undefined {
  try {
    const { owner, draft } = JSON.parse(localStorage.getItem(KEY) ?? "") as { owner: string; draft: Draft };
    return owner === me && now - draft.started < LASTS ? draft : undefined;
  } catch {
    return undefined;
  }
}

export function keepInspection(me: string, draft: Draft | undefined) {
  try {
    if (draft) localStorage.setItem(KEY, JSON.stringify({ owner: me, draft }));
    else localStorage.removeItem(KEY);
  } catch {
    // No room. It is still on screen.
  }
}

export const forgetInspection = () => localStorage.removeItem(KEY);
