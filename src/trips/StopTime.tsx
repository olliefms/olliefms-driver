import { useState } from "react";
import { useNavigate, useParams } from "react-router";
import { useNow, useTitle } from "../context.js";
import type { TimeField } from "../outbox.js";
import { Back, Plain } from "../shell/Shell.js";
import { boxValue, clock, MINUTE, momentOf } from "../time.js";
import { useUnsaved } from "../ui/unsaved.js";
import { mayRecord, type Stop, type Trip } from "./model.js";
import { useTrip } from "./queries.js";
import { recordTime } from "./record.js";

/** Sets or corrects when the driver came or left. */
export function StopTime({ field }: { field: TimeField }) {
  const { trip: id = "", stop: stopId } = useParams();
  const { trip } = useTrip(id);
  const stop = trip?.stops?.find((one) => one.id === stopId);
  const word = field === "actualArrival" ? "Arrival" : "Departure";
  useTitle(word);
  if (!trip || !stop) return null;
  if (!mayRecord(trip, stop) || (field === "actualDeparture" && !stop.actualArrival))
    return <Plain title="This time can't be changed now" />;
  return <Form key={stop.id} trip={trip} stop={stop} field={field} word={word} />;
}

const STEPS: [string, number][] = [
  ["−15", -15],
  ["−1", -1],
  ["+1", 1],
  ["+15", 15],
];

function Form(props: { trip: Trip; stop: Stop; field: TimeField; word: string }) {
  const { trip, stop, field, word } = props;
  const now = useNow();
  const go = useNavigate();
  const zone = stop.timezone;
  const [first] = useState(() => (stop[field] ? Date.parse(stop[field]) : Date.now()));
  const [at, setAt] = useState(first);
  useUnsaved(at !== first);
  // A second later, because the server shows the arrival without the part of a second that it keeps.
  const from = field === "actualDeparture" && stop.actualArrival ? Date.parse(stop.actualArrival) + 1_000 : 0;
  const to =
    field === "actualArrival" && stop.actualDeparture
      ? Date.parse(stop.actualDeparture)
      : Math.max(now, Date.now());
  const step = (minutes: number) => setAt((was) => Math.min(to, Math.max(from, was + minutes * MINUTE)));
  const problem =
    at > to + MINUTE
      ? field === "actualArrival" && stop.actualDeparture
        ? "That is after you left."
        : "That is in the future."
      : at < from - MINUTE
        ? "That is before you arrived."
        : undefined;
  const page = `/trips/${trip.id}/stops/${stop.id}`;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (problem) return;
        void recordTime(trip, stop, field, Math.min(to, Math.max(from, at)), `${word} set to`);
        go(page);
      }}
    >
      <Back to={page} />
      <h1>
        {word}, {stop.name}
      </h1>
      <section className="card clock">
        <output>{clock(at, zone)}</output>
        <label>
          Date and time
          <input
            type="datetime-local"
            required
            value={boxValue(at, zone)}
            max={boxValue(to, zone)}
            onChange={(e) => {
              const [day, time] = e.target.value.split("T");
              if (day && time) setAt(momentOf(day, time.slice(0, 5), zone));
            }}
          />
        </label>
        <div className="four">
          {STEPS.map(([label, minutes]) => (
            <button
              key={label}
              type="button"
              className="button"
              aria-label={`${label} minutes`}
              onClick={() => step(minutes)}
            >
              {label}
            </button>
          ))}
        </div>
      </section>
      {problem && (
        <p className="warn box" role="alert">
          {problem}
        </p>
      )}
      <button type="submit" className="button go big">
        Save time
      </button>
      {stop[field] && !(field === "actualArrival" && stop.actualDeparture) && (
        <button
          type="button"
          className="button"
          onClick={() => {
            void recordTime(trip, stop, field, null, `${word} cleared`);
            go(page);
          }}
        >
          Clear time
        </button>
      )}
    </form>
  );
}
