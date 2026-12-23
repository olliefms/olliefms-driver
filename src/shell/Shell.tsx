import { can } from "@olliefms/sdk";
import { useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router";
import { useClosed } from "../closed.js";
import { useEntries, useMe, useOnline, useTitle } from "../context.js";
import { Arrived } from "../notices/Arrived.js";
import { useUnread } from "../notices/queries.js";
import { outbox } from "../outbox.js";
import { when } from "../time.js";
import { useTrips } from "../trips/queries.js";
import { CompanyLogo } from "../ui/CompanyLogo.js";
import { Icon } from "../ui/Icon.js";
import { hush, useSaid } from "./said.js";

/** Whether what the driver did has reached the server, and how old what is on screen is. */
function Net() {
  const entries = useEntries();
  const online = useOnline();
  const closed = useClosed();
  const trips = useTrips();
  const stuck = entries.filter(({ problem }) => problem).length;
  const waiting = entries.length - stuck;
  const out = !online || closed || trips.error;
  if (stuck)
    return (
      <Link to="/unsent" className="net warn">
        {stuck} not accepted{waiting > 0 && `, ${waiting} waiting`}
      </Link>
    );
  if (waiting)
    return (
      <Link to="/unsent" className="net warn">
        {waiting} {outbox.loose() ? "waiting, keep the app open" : "waiting to send"}
      </Link>
    );
  if (out)
    return (
      <span className="net warn">
        {!online ? "No signal" : closed ? `Account ${closed}` : "Can't connect"}
        {trips.dataUpdatedAt > 0 && `, as of ${when(trips.dataUpdatedAt)}`}
      </span>
    );
  return <span className="net">All sent</span>;
}

/** Why nothing is sent or read anew. */
function Closed() {
  const queries = useQueryClient();
  const [busy, setBusy] = useState(false);
  const closed = useClosed();
  if (!closed) return null;
  return (
    <div className="closed" role="status">
      <span>
        <b>Your company's account is {closed}.</b> What you enter is kept on this phone until it opens again.
      </span>
      <button
        type="button"
        className="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          await queries.refetchQueries({ queryKey: ["me"] });
          setBusy(false);
        }}
      >
        Check again
      </button>
    </div>
  );
}

function Saying() {
  const said = useSaid();
  return (
    <div className="said" role="status">
      {said && (
        <>
          <span>{said.words}</span>
          <button
            type="button"
            onClick={() => {
              hush();
              said.undo?.();
            }}
          >
            {said.undo ? "Undo" : "OK"}
          </button>
        </>
      )}
    </div>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const me = useMe();
  const unread = useUnread();
  const trips = useTrips();
  const trip = trips.current;
  const { pathname } = useLocation();
  const onTrip = /^\/trips\/(?!past)/.test(pathname);
  const main = useRef<HTMLElement>(null);
  const [opened] = useState(pathname);
  const moved = useRef(false);
  // What was pressed is gone with the last page: a keyboard or a screen reader goes on from the new one's top.
  useEffect(() => {
    if (pathname !== opened) moved.current = true;
    if (!moved.current) return;
    main.current?.focus({ preventScroll: true });
    if (!location.hash) main.current?.scrollTo(0, 0);
  }, [pathname, opened]);
  return (
    <div className="shell">
      <header>
        <CompanyLogo />
        <strong>
          {trip
            ? `Trip ${trip.tripNumber}${trip.truck ? `, truck ${trip.truck.unitNumber}` : ""}`
            : "No trip"}
        </strong>
        <Net />
      </header>
      <Closed />
      <main ref={main} tabIndex={-1}>
        {children}
      </main>
      <Saying />
      <Arrived />
      <nav aria-label="Main">
        <NavLink to="/" end className={({ isActive }) => (isActive || onTrip ? "active" : "")}>
          <Icon name="trip" />
          Trip
        </NavLink>
        {(can(me, "settlements.list") || can(me, "expenses.list")) && (
          <NavLink to="/pay">
            <Icon name="pay" />
            Pay
          </NavLink>
        )}
        {can(me, "documents.create") && (
          <NavLink to="/scan">
            <Icon name="scan" />
            Scan
          </NavLink>
        )}
        <NavLink to="/alerts">
          <Icon name="alerts" />
          <span>Alerts{unread > 0 && <b className="count">{unread > 99 ? "99+" : unread}</b>}</span>
        </NavLink>
        <NavLink to="/more">
          <Icon name="more" />
          More
        </NavLink>
      </nav>
    </div>
  );
}

/** Back to a page by name, not by history: a page opened from an alert has none. */
export const Back = ({ to }: { to: string }) => (
  <Link to={to} className="back">
    <Icon name="back" size={18} />
    Back
  </Link>
);

export function Plain({ title, children }: { title: string; children?: ReactNode }) {
  useTitle(title);
  const go = useNavigate();
  return (
    <>
      <h1>{title}</h1>
      {children}
      <button type="button" className="button" onClick={() => go("/")}>
        Your trip
      </button>
    </>
  );
}
