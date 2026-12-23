import { useEffect } from "react";
import { Link, useLocation, useParams } from "react-router";
import { useNow, useTitle } from "../context.js";
import { Papers } from "../scan/Papers.js";
import { Back, Plain } from "../shell/Shell.js";
import { ago, when } from "../time.js";
import { appointment, appointmentName, kindOf, mayRecord, numberOf, SERVICE, warnings } from "./model.js";
import { useTips, useTrip } from "./queries.js";
import { Contacts, mapsLink, streetOf } from "./Site.js";
import { answerOf, TOPIC } from "./tips.js";

export function StopPage() {
  const { trip: id = "", stop: stopId } = useParams();
  const { trip, error } = useTrip(id);
  const stop = trip?.stops?.find((one) => one.id === stopId);
  const now = useNow();
  const { hash } = useLocation();
  const found = !!stop;
  const tips = useTips(trip)?.find(({ stopIds }) => stop && stopIds.includes(stop.id))?.tips ?? [];
  useTitle(stop?.name ?? "Stop");
  useEffect(() => {
    if (found && hash) document.getElementById(hash.slice(1))?.scrollIntoView();
  }, [found, hash]);
  if (!trip) return error ? <Plain title="Can't open this stop">{<p>{error.message}</p>}</Plain> : null;
  if (!stop) return <Plain title="This stop is no longer on the trip" />;
  const may = mayRecord(trip, stop);
  const at = `/trips/${trip.id}/stops/${stop.id}`;
  const time = (name: string, field: "arrival" | "departure") => {
    const iso = field === "arrival" ? stop.actualArrival : stop.actualDeparture;
    const source = field === "arrival" ? stop.arrivalSource : stop.departureSource;
    const sets = may && (field === "arrival" || !!stop.actualArrival);
    const words = (
      <>
        <span>
          <b>{name}</b>
          {iso && source === "geofence" && <small>From the truck's location</small>}
        </span>
        <span>{iso ? when(iso, stop.timezone, now) : sets ? "Set" : ""}</span>
      </>
    );
    return sets ? (
      <Link className="row sets" to={`${at}/${field}`}>
        {words}
      </Link>
    ) : (
      <div className="row">{words}</div>
    );
  };
  const notes = [stop.facility?.driverInstructions, stop.notes, stop.load?.specialInstructions].filter(
    Boolean,
  );
  const details = [
    stop.serviceType && SERVICE[stop.serviceType],
    stop.load && `Load ${stop.load.loadNumber}`,
    stop.load?.hazmat && "Hazmat, placarded",
  ].filter(Boolean);
  return (
    <>
      <Back to={`/trips/${trip.id}`} />
      <div>
        <small>{kindOf(stop)}</small>
        <h1>{stop.name}</h1>
        {stop.facility && (
          <a href={mapsLink(stop.facility)} target="_blank" rel="noreferrer">
            {streetOf(stop.facility)}
          </a>
        )}
      </div>
      {warnings(stop, now).map((words) => (
        <p key={words} className="warn box">
          {words}
        </p>
      ))}
      <section className="card list" aria-label="Times">
        <div className="row">
          <b>{appointmentName(stop)}</b>
          <span>{appointment(stop, now)}</span>
        </div>
        {stop.eta && !stop.actualArrival && (
          <div className="row">
            <b>ETA</b>
            <span>{when(stop.eta, stop.timezone, now)}</span>
          </div>
        )}
        {!stop.skipped && time("Arrived", "arrival")}
        {!stop.skipped && time("Departed", "departure")}
        {stop.skipped && (
          <div className="row">
            <b>Skipped</b>
          </div>
        )}
      </section>
      {(stop.reference || notes.length > 0 || details.length > 0) && (
        <section className="card" aria-label="Notes">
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
          {details.length > 0 && <p className="dim">{details.join(". ")}</p>}
        </section>
      )}
      <Papers trip={trip} stop={stop} />
      {!!stop.facility?.contacts.length && (
        <section className="card list" id="contacts" aria-label="Contacts">
          <h2>Call</h2>
          <Contacts stop={stop} />
        </section>
      )}
      {tips.length > 0 && (
        <section className="card" aria-labelledby="tips">
          <h2 id="tips">Driver tips</h2>
          {tips.map((tip) => (
            <p key={tip.id} className={tip.topic === "hazard" ? "warn box" : undefined}>
              <b>{TOPIC[tip.topic]}:</b> {answerOf(tip)}
              <small>
                {tip.status === "outdated"
                  ? "May be out of date"
                  : `${tip.status === "disputed" ? "Some drivers disagree. " : ""}Confirmed ${ago(tip.lastConfirmedAt, now)}`}
              </small>
            </p>
          ))}
        </section>
      )}
    </>
  );
}
