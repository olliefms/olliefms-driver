import { useSyncExternalStore } from "react";
import { closedNow } from "../closed.js";

// The line over the menu that says what was just done, and takes it back.

interface Said {
  words: string;
  undo?: () => void;
}
let said: Said | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();
const show = (next: Said | undefined) => {
  clearTimeout(timer);
  said = next;
  for (const listener of listeners) listener();
};

export function say(words: string, undo?: () => void) {
  show(undo ? { words, undo } : { words });
  timer = setTimeout(() => show(undefined), undo ? 20_000 : 6_000);
}
/** Says what becomes of an entry just made. */
export function saySending(words = "Sending") {
  if (closedNow()) say("Saved, sends when the account is open again");
  else say(navigator.onLine ? words : "Saved, sends when you have signal");
}
export const hush = () => show(undefined);
export const useSaid = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => said,
  );
