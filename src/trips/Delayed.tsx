import { useState } from "react";
import { useNavigate, useParams } from "react-router";
import { useMe, useNow, useTitle } from "../context.js";
import { can } from "../may.js";
import type { What } from "../outbox.js";
import { Back, Plain } from "../shell/Shell.js";
import { HOUR, MINUTE, when } from "../time.js";
import { useUnsaved } from "../ui/unsaved.js";
import { against, appointment, isUnderWay, running, type Stop, type Trip } from "./model.js";
import { useTrip } from "./queries.js";
import { reportDelay } from "./record.js";

type Reason = (What & { kind: "delay" })["reason"];
const REASONS: [Reason, string][] = [
  ["shipper_receiver", "Shipper or receiver"],
  ["traffic", "Traffic"],
  ["weather", "Weather"],
  ["breakdown", "Breakdown"],
  ["hours_of_service", "Hours"],
  ["other", "Other"],
];
const STEPS: [string, number][] = [
  ["−1 h", -60],
  ["−15", -15],
  ["+15", 15],
  ["+1 h", 60],
];

export function Delayed() {
  const { trip: id = "", stop: stopId } = useParams();
  const { trip } = useTrip(id);
  const me = useMe();
  useTitle("Delayed");
  if (!trip) return null;
  const stops = running(trip);
  const here = stops.findIndex((one) => one.id === stopId);
  // Held at a stop, what comes later is the arrival at the next one.
  const stop = stops[here]?.actualArrival ? stops[here + 1] : stops[here];
  if (here < 0 || !isUnderWay(trip) || !can(me, "checkCalls.create"))
    return <Plain title="Delays can't be reported on this trip" />;
  return <Form trip={trip} stop={stop} at={stops[here] as Stop} />;
}

const QUARTER = 15 * MINUTE;

function Form({ trip, stop, at }: { trip: Trip; stop: Stop | undefined; at: Stop }) {
  const now = useNow();
  const go = useNavigate();
  const [reason, setReason] = useState<Reason>();
  const [notes, setNotes] = useState("");
  const [first] = useState(() => {
    const known = stop?.eta ?? stop?.appointmentStart;
    return Math.ceil(Math.max(Date.now(), known ? Date.parse(known) : 0) / QUARTER) * QUARTER + HOUR;
  });
  const [eta, setEta] = useState(first);
  useUnsaved(!!reason || !!notes || eta !== first);
  const iso = new Date(eta).toISOString();
  const judged = stop && against(stop, iso, null);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!reason) return;
        void reportDelay(trip, stop ?? at, {
          reason,
          eta: stop ? iso : null,
          notes: notes.trim() || null,
        });
        go("/");
      }}
    >
      <Back to="/" />
      <h1>Delayed</h1>
      <fieldset className="chips two">
        <legend>Reason</legend>
        {REASONS.map(([value, label]) => (
          <label key={value}>
            <input
              type="radio"
              name="reason"
              required
              checked={reason === value}
              onChange={() => setReason(value)}
            />
            <span>{label}</span>
          </label>
        ))}
      </fieldset>
      {stop && (
        <section className="card" aria-label="New ETA">
          <p className="dim">{stop.name}</p>
          <dl className="facts">
            <div className={judged?.tone}>
              <dt>New ETA</dt>
              <dd aria-live="polite">{when(eta, stop.timezone, now)}</dd>
              {judged && <small>{judged.says}</small>}
            </div>
            <div>
              <dt>Appointment</dt>
              <dd>{appointment(stop, now)}</dd>
            </div>
          </dl>
          <div className="four">
            {STEPS.map(([label, minutes]) => (
              <button
                key={label}
                type="button"
                className="button"
                onClick={() =>
                  setEta((was) => Math.max(was + minutes * MINUTE, Math.ceil(Date.now() / QUARTER) * QUARTER))
                }
              >
                {label}
              </button>
            ))}
          </div>
        </section>
      )}
      <label className="field">
        Note
        <input value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} />
      </label>
      <button type="submit" className="button go big">
        Send to dispatch
      </button>
    </form>
  );
}
