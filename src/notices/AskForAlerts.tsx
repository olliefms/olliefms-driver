import { OllieApiError } from "@olliefms/sdk";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import type { Me } from "../auth/session.js";
import { useApp } from "../context.js";
import { can } from "../may.js";
import { InstallSteps } from "../pages/InstallSteps.js";
import { Notice } from "../pages/SignedOut.js";
import { plain } from "../problem.js";
import { Awake, usePhoneAlerts } from "./PhoneAlerts.js";
import { ASKED_KEY, turnOn } from "./push.js";

/** Whether to ask now: only as part of signing in, so that nothing covers a trip already on screen. */
export function useAsksForAlerts(me: Me): {
  state: "wait" | "ask" | "install" | "no";
  key: string;
  close: () => void;
} {
  const { justSignedIn, straight } = useApp();
  const [wanted, setWanted] = useState(
    () => !!justSignedIn && localStorage.getItem(ASKED_KEY) !== me.id && can(me, "push.subscribe"),
  );
  const { data, isPending } = usePhoneAlerts(me.id);
  useEffect(() => {
    if (!wanted || !isPending) return;
    const timer = setTimeout(() => setWanted(false), 5_000);
    return () => clearTimeout(timer);
  }, [wanted, isPending]);
  const install = data?.state === "install" && !!data.key && !!straight;
  const ask = install || (data?.state === "off" && !!data.key);
  // Told later, by an account that opens again or a signal that is back, it would cover what the driver is doing.
  const never = wanted && !isPending && !ask;
  useEffect(() => {
    if (never) setWanted(false);
  }, [never]);
  return {
    state: !wanted ? "no" : install ? "install" : ask ? "ask" : isPending ? "wait" : "no",
    key: data?.key ?? "",
    close: () => {
      localStorage.setItem(ASKED_KEY, me.id);
      setWanted(false);
    },
  };
}

/** On an iPhone, for whoever a link signed in at once: alerts come only to the app on the Home Screen. */
export const PutOnPhone = ({ close }: { close: () => void }) => (
  <Notice title="Put the app on your phone">
    <InstallSteps />
    <p>Sign in there once more. Alerts work only from the Home Screen.</p>
    <button type="button" className="button" onClick={close}>
      Not now
    </button>
  </Notice>
);

/** The last step of a first sign-in. The phone's own question can be asked only once, so this comes before it. */
export function AskForAlerts({ me, publicKey, close }: { me: Me; publicKey: string; close: () => void }) {
  const { client } = useApp().session;
  const queries = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  return (
    <Notice title="Get alerts on this phone">
      <p>New trips, added stops, cancellations and warnings about your stops, even when the app is closed.</p>
      <Awake />
      {problem && (
        <p className="warn box" role="alert">
          {problem}
        </p>
      )}
      <button
        type="button"
        className="button go big"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            const now = await turnOn(client, me.id, publicKey);
            // Or the first page says that they stopped.
            if (now === "on") queries.setQueryData(["push", me.id], { state: now, key: publicKey });
            close();
          } catch (e) {
            // A demo sends nothing out, which isn't worth stopping anybody for.
            if (e instanceof OllieApiError && e.code === "demo-blocked") return close();
            setProblem(plain(e, "This phone's push service didn't answer."));
            setBusy(false);
          }
        }}
      >
        Turn on alerts
      </button>
      <button type="button" className="button" onClick={close}>
        Not now
      </button>
    </Notice>
  );
}
