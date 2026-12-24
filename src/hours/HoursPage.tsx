import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { useMe, useNow, useTitle } from "../context.js";
import { can, whyNot } from "../may.js";
import { outbox } from "../outbox.js";
import { Back, Plain } from "../shell/Shell.js";
import { saySending } from "../shell/said.js";
import { duration, when } from "../time.js";
import type { Trip } from "../trips/model.js";
import { useTrips } from "../trips/queries.js";
import { aheadOf, isFresh, type NewHours, type Plan, type Question, STATUS } from "./model.js";
import { useHours, usePlan } from "./queries.js";

const OLD: Record<string, string> = {
  none: "No hours entered yet.",
  too_old: "The hours you entered are too old to plan with.",
  moved_since: "Your truck has moved since you entered your hours.",
  may_have_rested: "Your truck stood, or wasn't seen, for 10 hours or more. Enter your hours.",
};

export function HoursPage() {
  useTitle("Hours");
  const me = useMe();
  const now = useNow();
  const { hours, waiting, unusable, question, answered, known, error } = useHours();
  const { current } = useTrips();
  const { data: plan, error: unplanned, dataUpdatedAt } = usePlan(current);
  if (!can(me, "hos.available")) return <Plain title={whyNot(me, "hos.available", "You can't open this")} />;
  if (!known && !hours)
    return error ? (
      <Plain title="Can't open your hours">{<p>{error.message}</p>}</Plain>
    ) : (
      <p className="dim">Loading…</p>
    );
  return (
    <>
      <Back to="/more" />
      <h1>Hours left</h1>
      {question && <Parked key={`${question.times.at(-1)?.from} ${question.still}`} question={question} />}
      {hours ? (
        <section className="card" aria-label="Hours left">
          <dl className="facts">
            {(
              [
                ["Drive", hours.drive],
                ["Shift", hours.shift],
                ["Cycle", hours.cycle],
              ] as const
            ).map(([name, minutes]) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd>{duration(minutes)}</dd>
              </div>
            ))}
            <div>
              <dt>Entered</dt>
              <dd>
                {STATUS[hours.status]}
                <small>{when(hours.asOf, undefined, now)}</small>
              </dd>
            </div>
            {hours.estimate && (
              <div>
                <dt>Estimated</dt>
                <dd>
                  From your truck
                  <small>last seen {when(hours.estimate.seenAt, undefined, now)}</small>
                </dd>
              </div>
            )}
          </dl>
          {!!hours.estimate?.rests.length && !question && (
            <p className="warn">Counts a rest that nobody confirmed.</p>
          )}
          {!isFresh(hours, now) && <p className="warn">As of {when(hours.at, undefined, now)}.</p>}
        </section>
      ) : (
        !(question && unusable === "may_have_rested") && (
          <p className="card">
            {answered
              ? "Working out your hours left. This needs signal."
              : (OLD[unusable ?? "none"] ?? OLD.none)}
          </p>
        )
      )}
      {can(me, "hos.hours.create") && (
        <Link className="button go" to="/hours/enter">
          {hours ? "Update" : "Enter hours"}
        </Link>
      )}
      {current && !waiting && plan && (
        <Planned plan={plan} trip={current} at={dataUpdatedAt} asked={!!question} />
      )}
      {current && !waiting && !plan && unplanned && (
        <p className="card">
          Trip {current.tripNumber} can't be planned. {unplanned.message}
        </p>
      )}
    </>
  );
}

/** One press settles what nobody can see from outside: whether a driver whose truck stood was off duty. */
function Parked({ question }: { question: Question }) {
  const me = useMe();
  const now = useNow();
  const { times, still, offDuty, onDuty } = question;
  const pressed = useRef(false);
  // It can come up right under a thumb that was going for something else.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setReady(true), 1_000);
    return () => clearTimeout(timer);
  }, []);
  const answer = (hours: NewHours) => {
    if (pressed.current) return;
    pressed.current = true;
    void outbox.add({
      trip: "",
      tripNumber: "",
      stop: "",
      stopName: "",
      timezone: "",
      what: {
        kind: "hours",
        answer: true,
        hours: { ...hours, ...(me.driverProfileId && { driverId: me.driverProfileId }) },
      },
    });
    saySending();
  };
  return (
    <section className="card" aria-labelledby="parked">
      <h2 id="parked">{times.length > 1 ? "Off duty all these times?" : "Off duty the whole time?"}</h2>
      <p>Your truck {still ? "has stood" : "stood"} still:</p>
      {times.map(({ from, to }, i) => (
        <p key={from}>
          {when(from, undefined, now)} to {still && i === times.length - 1 ? "now" : when(to, undefined, now)}
        </p>
      ))}
      <div className="two">
        <button type="button" className="button go" disabled={!ready} onClick={() => answer(offDuty)}>
          Off duty
        </button>
        <button type="button" className="button" disabled={!ready} onClick={() => answer(onDuty)}>
          On duty
        </button>
      </div>
    </section>
  );
}

const VERDICT: Record<Plan["verdict"], string> = {
  on_time: "On time",
  late: "Late",
  unknown: "Not sure",
};

function Planned({ plan, trip, at, asked }: { plan: Plan; trip: Trip; at: number; asked: boolean }) {
  const now = useNow();
  const ahead = aheadOf(plan, trip.stops ?? []);
  // On a team, or after an earlier trip, it may be about somebody else, and the server says whom.
  const mine = plan.drivers.length === 1 && !plan.after.length;
  const moved = mine && plan.warnings.some(({ code }) => code === "truck_moved");
  // Asked above, with the times.
  const told = [...(moved ? ["truck_moved"] : []), ...(mine && asked ? ["rest_estimated"] : [])];
  return (
    <section className="card list" aria-labelledby="plan">
      <h2 id="plan">Plan for trip {trip.tripNumber}</h2>
      {!isFresh({ at }, now) && <p className="warn">As of {when(at, undefined, now)}.</p>}
      {moved && <p className="warn">Your truck has moved since you entered your hours. Update them.</p>}
      <div className="row">
        <b className={plan.verdict === "on_time" ? "good" : "warn"}>{VERDICT[plan.verdict]}</b>
        {plan.leaveBy && <span>Leave by {when(plan.leaveBy, undefined, now)}</span>}
      </div>
      {ahead.map(({ name, from, to, late, timezone }) => (
        <div key={`${name} ${from}`} className="row">
          <span>
            <b>{name}</b>
            {late > 0 && <small className="warn">{duration(late)} late</small>}
          </span>
          <span>
            {when(from, timezone, now)}
            {to && ` to ${when(to, timezone, now)}`}
          </span>
        </div>
      ))}
      {plan.warnings
        .filter(({ code }) => !told.includes(code))
        .map(({ code, message }) => (
          <p key={`${code} ${message}`} className="warn">
            {message}
          </p>
        ))}
      <details className="dim">
        <summary>About this plan</summary>
        {plan.notice}
      </details>
    </section>
  );
}

/** On the trip's page, for a driver who keeps their hours here. */
export function HoursRow() {
  const now = useNow();
  const { hours, unusable, question } = useHours();
  if (!hours && (!unusable || unusable === "none")) return null;
  return (
    <section className="card list" aria-label="Hours">
      <Link className="row" to="/hours">
        <b>Hours</b>
        {hours ? (
          <span>
            {duration(hours.drive)} drive
            {!isFresh(hours, now) && <small>As of {when(hours.at, undefined, now)}</small>}
            {question && <small className="warn">Confirm your rest</small>}
          </span>
        ) : (
          <span className="warn">{question ? "Were you off duty?" : "Update them"}</span>
        )}
      </Link>
    </section>
  );
}
