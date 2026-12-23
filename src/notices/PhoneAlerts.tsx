import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useApp, useMe } from "../context.js";
import { InstallSteps } from "../pages/InstallSteps.js";
import { plain } from "../problem.js";
import { type PushState, pushKey, pushState, turnOff, turnOn } from "./push.js";

/** Whether this phone shows alerts while the app is closed, and the server's key where it can. */
export function usePhoneAlerts(me: string) {
  const { client } = useApp().session;
  return useQuery({
    queryKey: ["push", me],
    staleTime: 0,
    queryFn: async (): Promise<{ state: PushState; key: string | null }> => ({
      state: await pushState(me),
      key: await pushKey(client),
    }),
  });
}

/** Turns the phone's alerts on or off. `quiet` says nothing where there is nothing to do. */
export function PhoneAlerts({ quiet = false }: { quiet?: boolean }) {
  const { client } = useApp().session;
  const me = useMe();
  const queries = useQueryClient();
  const { data } = usePhoneAlerts(me.id);
  const change = useMutation({
    networkMode: "always",
    mutationFn: async (key: string | null) => {
      if (key) await turnOn(client, me.id, key);
      else await turnOff(client);
    },
    onSettled: () => queries.invalidateQueries({ queryKey: ["push"] }),
  });
  if (!data) return null;
  const { state, key } = data;
  if (state === "on")
    return quiet ? null : (
      <section className="card split">
        <span>
          <b>Alerts on this phone</b>
          <small>On</small>
        </span>
        <button
          type="button"
          className="button"
          disabled={change.isPending}
          onClick={() => change.mutate(null)}
        >
          Turn off
        </button>
      </section>
    );
  if (!key || state === "unable")
    return quiet ? null : (
      <p className="card">
        {key
          ? "This browser can't show alerts while the app is closed."
          : "Your company hasn't turned phone alerts on."}
      </p>
    );
  return (
    <section className="card">
      <b>This phone doesn't show alerts yet</b>
      {state === "install" && <InstallSteps />}
      {state === "blocked" && (
        <p>They are blocked. Allow notifications for this app in your phone's settings.</p>
      )}
      {change.error && (
        <p className="warn box" role="alert">
          {plain(change.error)}
        </p>
      )}
      {state === "off" && (
        <button
          type="button"
          className="button go"
          disabled={change.isPending}
          onClick={() => change.mutate(key)}
        >
          Turn on alerts
        </button>
      )}
    </section>
  );
}
