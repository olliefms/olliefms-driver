import { useEffect } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router";
import { useMe, useTitle } from "../context.js";
import { when } from "../time.js";
import { unsaved } from "../ui/unsaved.js";
import { linkOf, pageOf } from "./model.js";
import { PhoneAlerts } from "./PhoneAlerts.js";
import { useAlerts, useMarkRead } from "./queries.js";

export function Alerts() {
  useTitle("Alerts");
  const me = useMe();
  const { data, error } = useAlerts();
  const mark = useMarkRead();
  const newest = data?.[0];
  return (
    <>
      <div className="split">
        <h1>Alerts</h1>
        {newest && data.some(({ readAt }) => !readAt) && (
          <button type="button" className="button bare" onClick={() => mark.mutate({ upTo: newest.id })}>
            Mark all read
          </button>
        )}
      </div>
      <PhoneAlerts quiet />
      {error && !data && <p className="card">{error.message}</p>}
      {data && (
        <section className="card list" aria-label="All alerts">
          {data.length === 0 && <p>None yet.</p>}
          {data.map((one) => {
            const page = linkOf(me, one);
            const words = (
              <>
                <span>
                  {one.readAt ? one.title : <b>{one.title}</b>}
                  {!one.readAt && <span className="hidden"> (new)</span>}
                  {one.body && <small>{one.body}</small>}
                </span>
                <span className={one.readAt ? "dim" : "good"}>{when(one.createdAt)}</span>
              </>
            );
            const read = () => !one.readAt && mark.mutate({ id: one.id });
            return page ? (
              <Link key={one.id} to={page} className="row" onClick={read}>
                {words}
              </Link>
            ) : (
              <button key={one.id} type="button" className="row" onClick={read}>
                {words}
              </button>
            );
          })}
        </section>
      )}
    </>
  );
}

/** Where an alert pressed on the phone's lock screen comes in. */
export function OpenAlert() {
  const [asked] = useSearchParams();
  const id = Number(asked.get("id"));
  const { mutate } = useMarkRead();
  useEffect(() => {
    if (Number.isInteger(id) && id > 0) mutate({ id });
  }, [id, mutate]);
  return <Navigate to={pageOf(asked.get("path")) ?? "/alerts"} replace />;
}

/** Goes where a pressed alert says when the app is already open. */
export function useOpened() {
  const go = useNavigate();
  useEffect(() => {
    const open = (e: MessageEvent<{ open?: unknown }>) => {
      const to = e.data?.open;
      if (typeof to !== "string" || !to.startsWith("/open?")) return;
      // Without an answer it opens a window of its own.
      if (unsaved()) return;
      e.ports[0]?.postMessage("opened");
      go(to);
    };
    navigator.serviceWorker?.addEventListener("message", open);
    return () => navigator.serviceWorker?.removeEventListener("message", open);
  }, [go]);
}
