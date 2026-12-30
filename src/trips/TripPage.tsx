import { useEffect, useState } from "react";
import { Link, Navigate, useLocation, useParams } from "react-router";
import { useNow, useTitle } from "../context.js";
import { HoursRow } from "../hours/HoursPage.js";
import { PhoneAlerts } from "../notices/PhoneAlerts.js";
import { Back, Plain } from "../shell/Shell.js";
import { when } from "../time.js";
import { TruckRow } from "../truck/TruckPage.js";
import { dial } from "../ui/phone.js";
import {
  against,
  appointment,
  appointmentName,
  cityOf,
  currentStop,
  endsTrip,
  isUnderWay,
  kindOf,
  lateBy,
  milesOf,
  numberOf,
  routeName,
  running,
  type Stop,
  type Trip,
  warnings,
} from "./model.js";
import { type News, sayChanges } from "./news.js";
import { useNews, useTips, useTrip, useTrips } from "./queries.js";
import { recordTime } from "./record.js";
import { mapsLink, streetOf } from "./Site.js";

/** What the app opens on: the stop ahead, and the rest of the trip under it. */
export function Home() {
  useTitle("Your trip");
  const { trips, current, next, last, error, refetch } = useTrips();
  const { news } = useNews();
  if (!trips)
    return error ? (
      <>
        <h1>Can't load your trips</h1>
        <p>{error.message}</p>
        <button type="button" className="button" onClick={() => refetch()}>
          Try again
        </button>
      </>
    ) : (
      <p className="dim">Loading…</p>
    );
  return (
    <>
      <PhoneAlerts quiet lost />
      <Banners news={news} />
      {current ? (
        <Run trip={current} />
      ) : (
        <>
          <h1>No trip yet</h1>
          <p className="card">You'll get an alert when one is dispatched.</p>
        </>
      )}
      <TruckRow />
      <HoursRow />
      {next.length > 0 && (
        <section className="card list" aria-labelledby="next">
          <h2 id="next">Next</h2>
          {next.map((trip) => (
            <TripRow key={trip.id} trip={trip} />
          ))}
        </section>
      )}
      {!current && last && (
        <section className="card list" aria-labelledby="last">
          <h2 id="last">Last trip</h2>
          <TripRow trip={last} />
        </section>
      )}
    </>
  );
}

const Banners = ({ news }: { news: News[] }) =>
  news.map((one) => (
    <Link key={one.id} to={`/trips/${one.id}/changes`} className="banner warn">
      <b>
        Trip {one.number}
        {one.over ? ` ${one.over}` : ""}
      </b>
      {!one.over && <span>{sayChanges(one.changes)}</span>}
    </Link>
  ));

export function TripRow({ trip }: { trip: Trip }) {
  const now = useNow();
  const stops = running(trip);
  const first = stops[0];
  const left = stops.at(-1)?.actualDeparture;
  const at =
    trip.status === "cancelled" ? "Canceled" : left ? when(left, stops.at(-1)?.timezone, now) : undefined;
  return (
    <Link to={`/trips/${trip.id}`} className="row">
      <span>
        <b>{routeName(trip)}</b>
        <small>
          Trip {trip.tripNumber}, {stops.length} {stops.length === 1 ? "stop" : "stops"}
          {(trip.status === "assigned" || trip.status === "planned") && ", not dispatched"}
        </small>
      </span>
      <span>{at ?? (first && appointment({ ...first, appointmentEnd: null }, now))}</span>
    </Link>
  );
}

export function TripPage() {
  const { trip: id = "" } = useParams();
  const { trip, error } = useTrip(id);
  const news = useNews().news.filter((one) => one.id === id);
  useTitle(trip ? `Trip ${trip.tripNumber}` : "Trip");
  // One that went to somebody else can't be opened any more, only read about.
  if (!trip && news.some(({ over }) => over)) return <Navigate to={`/trips/${id}/changes`} replace />;
  if (!trip) return error ? <Plain title="Can't open this trip">{<p>{error.message}</p>}</Plain> : null;
  return (
    <>
      <Back to="/" />
      <h1>{routeName(trip)}</h1>
      <p className="dim">
        Trip {trip.tripNumber}
        {trip.truck && `, truck ${trip.truck.unitNumber}`}
        {trip.trailers.length > 0 && `, trailer ${trip.trailers.map((t) => t.unitNumber).join(", ")}`}
        {trip.status === "cancelled" && ", canceled"}
        {(trip.status === "assigned" || trip.status === "planned") && ", not dispatched"}
      </p>
      <Banners news={news} />
      <Run trip={trip} />
    </>
  );
}

function Run({ trip }: { trip: Trip }) {
  const now = useNow();
  const stop = isUnderWay(trip) ? currentStop(trip) : undefined;
  const miles = milesOf(trip);
  return (
    <>
      {stop && <Ahead trip={trip} stop={stop} />}
      {trip.notes && (
        <section className="card">
          <h2>Trip notes</h2>
          <p className="notes">{trip.notes}</p>
        </section>
      )}
      <section className="card list" aria-labelledby={`stops-${trip.id}`}>
        <h2 id={`stops-${trip.id}`}>Stops{miles !== undefined && `, ${miles.toLocaleString("en-US")} mi`}</h2>
        {(trip.stops ?? []).map((one) => (
          <Link key={one.id} to={`/trips/${trip.id}/stops/${one.id}`} className="row">
            <span>
              <b>{one.name}</b>
              <small>{[kindOf(one), cityOf(one)].filter(Boolean).join(", ")}</small>
            </span>
            <span className={one === stop ? "good" : one.actualDeparture || one.skipped ? "dim" : ""}>
              {one.skipped
                ? "Skipped"
                : one.actualDeparture
                  ? `Left ${when(one.actualDeparture, one.timezone, now)}`
                  : one.actualArrival
                    ? "Here"
                    : appointment({ ...one, appointmentEnd: null }, now)}
            </span>
          </Link>
        ))}
      </section>
    </>
  );
}

/** The stop to drive to or standing at, and the one thing to press. */
function Ahead({ trip, stop }: { trip: Trip; stop: Stop }) {
  const now = useNow();
  const stops = running(trip);
  const at = `/trips/${trip.id}/stops/${stop.id}`;
  const reached = stop.actualArrival ?? stop.eta;
  const judged = reached ? against(stop, reached, lateBy(stop)) : undefined;
  const contacts = stop.facility?.contacts ?? [];
  const hazards = useTips(trip)
    ?.filter(({ stopIds }) => stopIds.includes(stop.id))
    .flatMap(({ tips }) => tips.filter(({ topic, status }) => topic === "hazard" && status !== "outdated"));
  const notes = [stop.facility?.driverInstructions, stop.notes, stop.load?.specialInstructions].filter(
    Boolean,
  );
  return (
    <section className="card ahead" aria-label="The stop ahead">
      <Link to={at}>
        <small>
          {kindOf(stop)}, stop {stops.indexOf(stop) + 1} of {stops.length}
        </small>
        <h1>{stop.name}</h1>
        {stop.facility && <span>{streetOf(stop.facility)}</span>}
      </Link>
      <dl className="facts">
        <div>
          <dt>{appointmentName(stop)}</dt>
          <dd>{appointment(stop, now)}</dd>
        </div>
        {reached && (
          <div className={judged?.tone}>
            <dt>{stop.actualArrival ? "Arrived" : "ETA"}</dt>
            <dd>{when(reached, stop.timezone, now)}</dd>
            {judged && <small>{judged.says}</small>}
          </div>
        )}
      </dl>
      {warnings(stop, now).map((words) => (
        <p key={words} className="warn box">
          {words}
        </p>
      ))}
      {hazards?.map(({ id, text }) => (
        <p key={id} className="warn box">
          <b>Hazard:</b> {text}
        </p>
      ))}
      {stop.load?.hazmat && (
        <p>
          <b>Hazmat, placarded</b>
        </p>
      )}
      {(stop.reference || notes.length > 0) && (
        <div>
          {stop.reference && (
            <p>
              <b>{numberOf(stop)}</b>
            </p>
          )}
          {notes.map((words) => (
            <p key={words} className="notes">
              {words}
            </p>
          ))}
        </div>
      )}
      <Press trip={trip} stop={stop} last={stops.at(-1) === stop && endsTrip(stop)} />
      <div className="three">
        {stop.facility && (
          <a className="button" href={mapsLink(stop.facility)} target="_blank" rel="noreferrer">
            Navigate
          </a>
        )}
        {contacts.length === 1 && contacts[0] && (
          <a className="button" href={dial(contacts[0].phone)}>
            Call
          </a>
        )}
        {contacts.length > 1 && (
          <Link className="button" to={`${at}#contacts`}>
            Call
          </Link>
        )}
        <Link className="button" to={`${at}/delayed`}>
          Delayed
        </Link>
      </div>
    </section>
  );
}

/** Long enough that a second tap meant for Arrive doesn't also say that the truck has left. */
const SETTLE = 2_000;
const DOUBLE_TAP = 700;

function Press({ trip, stop, last }: { trip: Trip; stop: Stop; last: boolean }) {
  const field = stop.actualArrival ? "actualDeparture" : "actualArrival";
  const which = `${stop.id} ${field}`;
  const [first] = useState(which);
  // Ready at once where the app opens on it. From another page, such as "Got it", a second tap would press it.
  const [ready, setReady] = useState(useLocation().key === "default" ? which : undefined);
  useEffect(() => {
    const timer = setTimeout(() => setReady(which), which === first ? DOUBLE_TAP : SETTLE);
    return () => {
      clearTimeout(timer);
      setReady(undefined);
    };
  }, [which, first]);
  const [pressed, setPressed] = useState<string>();
  return (
    <button
      type="button"
      className="button go big"
      disabled={ready !== which || pressed === which}
      onClick={() => {
        setPressed(which);
        const at = Date.now();
        void recordTime(trip, stop, field, at, stop.actualArrival ? "Departed" : "Arrived").finally(() =>
          setPressed(undefined),
        );
      }}
    >
      {!stop.actualArrival ? "Arrive" : last ? "Depart, finish trip" : "Depart"}
    </button>
  );
}
