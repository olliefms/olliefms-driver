import { createContext, useContext, useEffect, useState, useSyncExternalStore } from "react";
import type { Me, Session } from "./auth/session.js";
import type { AppConfig } from "./config.js";
import { outbox } from "./outbox.js";
import type { Theme } from "./theme/theme.js";
import { MINUTE } from "./time.js";

export interface App {
  config: AppConfig;
  theme: Theme;
  /** Why the install's own theme was not used. */
  themeProblem?: string;
  session: Session;
  /** The page was opened by coming back from the sign-in page. */
  justSignedIn?: boolean;
  /** By a link to /sign-in, so without having seen how to put the app on the phone. */
  straight?: boolean;
}

export const AppContext = createContext<App | undefined>(undefined);
export function useApp(): App {
  const app = useContext(AppContext);
  if (!app) throw new Error("useApp outside the app");
  return app;
}

export const MeContext = createContext<Me | undefined>(undefined);
/** The driver signed in. Only for pages inside the signed-in frame. */
export function useMe(): Me {
  const me = useContext(MeContext);
  if (!me) throw new Error("useMe outside the signed-in app");
  return me;
}

export function useOnline(): boolean {
  return useSyncExternalStore(
    (changed) => {
      addEventListener("online", changed);
      addEventListener("offline", changed);
      return () => {
        removeEventListener("online", changed);
        removeEventListener("offline", changed);
      };
    },
    () => navigator.onLine,
  );
}

/** The time, moving on every half minute. */
export function useNow(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), MINUTE / 2);
    return () => clearInterval(timer);
  }, []);
  return now;
}

export const useEntries = () => useSyncExternalStore(outbox.subscribe, outbox.entries);

export function useTitle(title: string) {
  const { theme } = useApp();
  useEffect(() => {
    document.title = `${title} · ${theme.brand.name}`;
  }, [title, theme]);
}
