import { useSyncExternalStore } from "react";

// Putting the app on the phone. Android's browsers offer it to the page as an event. On an iPhone only the
// person can do it, from the Share menu, and only then does the phone show the app's alerts. What an iPhone
// keeps for the app on the Home Screen is apart from the browser's, so installing comes before signing in.

interface InstallPrompt extends Event {
  prompt(): Promise<{ outcome: "accepted" | "dismissed" }>;
}

export type Phone = "iphone" | "android" | "other";
export const phone = (agent = navigator.userAgent, touch = navigator.maxTouchPoints): Phone =>
  /iPhone|iPad/.test(agent) || (/Macintosh/.test(agent) && touch > 1)
    ? "iphone"
    : /Android/.test(agent)
      ? "android"
      : "other";

export const installed = (): boolean => matchMedia("(display-mode: standalone)").matches;

let offer: InstallPrompt | undefined;
let done = false;
const listeners = new Set<() => void>();
const changed = () => {
  for (const listener of listeners) listener();
};

/** Listens from the start: the browser offers once, perhaps before anything is on screen. */
export function watchInstall() {
  addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    offer = e as InstallPrompt;
    changed();
  });
  addEventListener("appinstalled", () => {
    offer = undefined;
    done = true;
    changed();
  });
}

export type InstallState = "installed" | "done" | "offered" | "by-hand" | "none";
const state = (): InstallState => {
  if (installed()) return "installed";
  if (done) return "done";
  if (offer) return "offered";
  return phone() === "other" ? "none" : "by-hand";
};
export const useInstallState = (): InstallState =>
  useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, state);

/** Asks the browser to install the app. An offer can be used once. */
export async function install() {
  const asked = offer;
  offer = undefined;
  await asked?.prompt();
  changed();
}
