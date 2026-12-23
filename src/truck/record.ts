import { type Entry, outbox, type Pages, type What } from "../outbox.js";
import { say } from "../shell/said.js";
import { unitsOf } from "./model.js";

type Of<K extends What["kind"]> = Omit<Extract<What, { kind: K }>, "kind">;
const add = (what: What, pages?: Pages) =>
  outbox.add({ trip: "", tripNumber: "", stop: "", stopName: "", timezone: "", what }, pages);

/**
 * Takes back what was done with a trailer. Where the server may have it already, the opposite is sent after it:
 * hooking it again, or dropping it.
 */
export async function undo({ id, what }: Entry) {
  if (await outbox.unsend(id)) return;
  if (what.kind === "hook") {
    const { truck, unit, type, trailer: named } = what;
    const trailer = "trailerId" in named ? named.trailerId : null;
    await add({ kind: "drop", truck, unit, type, trailer, named, facility: null });
  }
  if (what.kind === "swap") await add({ ...what, on: what.off, off: what.on, facility: null });
  if (what.kind === "drop") {
    const { truck, unit, type, named } = what;
    await add({ kind: "hook", truck, unit, type, trailer: named });
  }
}

export async function hook(what: Of<"hook">) {
  const entry = await add({ kind: "hook", ...what });
  say(`Hooked ${what.unit}`, () => void undo(entry));
}

export async function swap(what: Of<"swap">) {
  const entry = await add({ kind: "swap", ...what });
  say(swapWords(what), () => void undo(entry));
}
export const swapWords = ({ on, off }: Pick<Of<"swap">, "on" | "off">): string =>
  [on.length && `Hooked ${unitsOf(on)}`, off.length && `${on.length ? "d" : "D"}ropped ${unitsOf(off)}`]
    .filter(Boolean)
    .join(", ");

export async function drop(what: Of<"drop">) {
  const entry = await add({ kind: "drop", ...what });
  say(`Dropped ${what.unit}`, () => void undo(entry));
}

export async function reportDefect(what: Of<"defect">, pages: Pages) {
  const entry = await add({ kind: "defect", ...what }, pages.length ? pages : undefined);
  say(navigator.onLine ? "Sending" : "Saved, sends when you have signal");
  return entry;
}

export const sawDefect = (defect: string, words: string) => add({ kind: "seen", defect, words });
