import { outbox, type Pages, type What } from "../outbox.js";
import { say } from "../shell/said.js";

type Of<K extends What["kind"]> = Omit<Extract<What, { kind: K }>, "kind">;
const add = (what: What, pages?: Pages) =>
  outbox.add({ trip: "", tripNumber: "", stop: "", stopName: "", timezone: "", what }, pages);

/** Taking either back is doing the other: they are sent in order, and one that changes nothing is let go. */
export async function hook(what: Of<"hook">) {
  await add({ kind: "hook", ...what });
  const { truck, unit, trailer } = what;
  const id = "trailerId" in trailer ? trailer.trailerId : null;
  say(`Hooked ${unit}`, () => void add({ kind: "drop", truck, unit, trailer: id, facility: null }));
}

export async function drop(what: Of<"drop">, type: string | null) {
  await add({ kind: "drop", ...what });
  const { truck, unit, trailer: id } = what;
  const trailer = id ? { trailerId: id } : { unitNumber: unit };
  say(`Dropped ${unit}`, () => void add({ kind: "hook", truck, unit, type, trailer }));
}

export async function reportDefect(what: Of<"defect">, pages: Pages) {
  const entry = await add({ kind: "defect", ...what }, pages.length ? pages : undefined);
  say(navigator.onLine ? "Sending" : "Saved, sends when you have signal");
  return entry;
}

export const sawDefect = (defect: string, words: string) => add({ kind: "seen", defect, words });
