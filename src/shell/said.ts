import { useSyncExternalStore } from "react";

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
