import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useApp, useMe } from "../context.js";
import { phone } from "../install.js";
import { InstallSteps } from "../pages/InstallSteps.js";
import { plain } from "../problem.js";
import { when } from "../time.js";
import {
  browserName,
  keepPush,
  lastCame,
  type PushState,
  pushKey,
  pushState,
  showTest,
  turnOff,
  turnOn,
  wantsPush,
} from "./push.js";

/**
 * Whether this phone shows alerts while the app is closed, and the server's key where it can. Read each time the app
 * comes into view, and put right first where that needs no press.
 */
export function usePhoneAlerts(me: string) {
  const { client } = useApp().session;
  return useQuery({
    queryKey: ["push", me],
    staleTime: 0,
    refetchOnReconnect: true,
    queryFn: async (): Promise<{ state: PushState; key: string | null; came?: number | undefined }> => {
      await keepPush(client, me).catch(() => {});
      return { state: await pushState(me), key: await pushKey(client), came: await lastCame() };
    },
  });
}

/** Android lets a browser sleep, and an installed app gets its alerts through the browser: they come when it is opened. */
export const Awake = () =>
  phone() === "android" && (
    <p>
      So alerts come on time: phone Settings, Apps, {browserName() ?? "your browser"}, Battery, Unrestricted.
    </p>
  );

/** Turns the phone's alerts on or off. `quiet` says nothing where there is nothing to do, `lost` only that they stopped. */
export function PhoneAlerts({ quiet = false, lost = false }: { quiet?: boolean; lost?: boolean }) {
  const { client } = useApp().session;
  const me = useMe();
  const queries = useQueryClient();
  const { data } = usePhoneAlerts(me.id);
  const change = useMutation({
    networkMode: "always",
    mutationFn: async (key: string | null) => {
      if (!key) return turnOff(client);
      const now = await turnOn(client, me.id, key);
      if (now === "on") queries.setQueryData(["push", me.id], { state: now, key });
    },
    onSettled: () => queries.invalidateQueries({ queryKey: ["push"] }),
  });
  const test = useMutation({ networkMode: "always", mutationFn: showTest });
  const stopped = wantsPush(me.id);
  if (!data || (lost && !stopped)) return null;
  const { state, key, came } = data;
  if (state === "on")
    return quiet ? null : (
      <section className="card">
        <div className="split">
          <span>
            <b>Alerts on this phone</b>
            <small>On{came && `, last one came ${when(came)}`}</small>
          </span>
          <button type="button" className="button" onClick={() => test.mutate()}>
            Test
          </button>
          <button
            type="button"
            className="button"
            disabled={change.isPending}
            onClick={() => change.mutate(null)}
          >
            Turn off
          </button>
        </div>
        <Awake />
        {test.isSuccess && (
          <p>No test alert? Check this phone's notification settings for the app or browser.</p>
        )}
        {test.error && (
          <p className="warn box" role="alert">
            {plain(test.error)}
          </p>
        )}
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
      <b>{stopped ? "Alerts stopped on this phone" : "This phone doesn't show alerts yet"}</b>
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
