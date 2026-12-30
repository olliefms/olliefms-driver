import { Link } from "react-router";
import { useMe, useNow, useTitle } from "../context.js";
import { can, whyNot } from "../may.js";
import { Back, Plain } from "../shell/Shell.js";
import { duration, when } from "../time.js";
import type { Trip } from "../trips/model.js";
import { useTrips } from "../trips/queries.js";
import { aheadOf, isFresh, type Plan, STATUS } from "./model.js";
import { useHours, usePlan } from "./queries.js";

const OLD: Record<string, string> = {
  none: "No hours entered yet.",
  too_old: "Your hours are out of date. Enter your current hours.",
  moved_since: "Your truck has moved since you entered your hours.",
  may_have_rested: "No driving seen for 10 hours or more. Enter your hours.",
};

export function HoursPage() {
  useTitle("Hours");
  const me = useMe();
  const now = useNow();
  const { hours, waiting, unusable, known, error } = useHours();
  const { current } = useTrips();
  const { data: plan, error: unplanned, dataUpdatedAt } = usePlan(current);
  /** The last, which the clocks start from. One before it, or a broken one entered, no longer matters. */
  const rest = hours?.estimate?.rests?.at(-1);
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
          {rest ? (
            <p className="warn">
              Parked {when(rest.from, undefined, now)} to {when(rest.to, undefined, now)}, counted as rest.
            </p>
          ) : (
            hours.restBroken && (
              <p className="warn">
                Driving or work since that rest began. Rest counted from {when(hours.asOf, undefined, now)}.
              </p>
            )
          )}
          {!isFresh(hours, now) && <p className="warn">As of {when(hours.at, undefined, now)}.</p>}
        </section>
      ) : (
        <p className="card">{OLD[unusable ?? "none"] ?? OLD.none}</p>
      )}
      {can(me, "hos.hours.create") && (
        <Link className="button go" to="/hours/enter">
          {hours ? "Update" : "Enter hours"}
        </Link>
      )}
      {current && !waiting && plan && <Planned plan={plan} trip={current} at={dataUpdatedAt} />}
      {current && !waiting && !plan && unplanned && (
        <p className="card">
          Trip {current.tripNumber} can't be planned. {unplanned.message}
        </p>
      )}
    </>
  );
}

const VERDICT: Record<Plan["verdict"], string> = {
  on_time: "On time",
  late: "Late",
  unknown: "Not sure",
};

function Planned({ plan, trip, at }: { plan: Plan; trip: Trip; at: number }) {
  const now = useNow();
  const ahead = aheadOf(plan, trip.stops ?? []);
  // On a team, or after an earlier trip, it may be about somebody else, and the server says whom.
  const mine = plan.drivers.length === 1 && !plan.after.length;
  const moved = mine && plan.warnings.some(({ code }) => code === "truck_moved");
  return (
    <section className="card list" aria-labelledby="plan">
      <h2 id="plan">Plan for trip {trip.tripNumber}</h2>
      {!isFresh({ at }, now) && <p className="warn">As of {when(at, undefined, now)}.</p>}
      {moved && <p className="warn">Truck moved since. Update your hours.</p>}
      <div className="row">
        {/* "On time" beside a time after the appointment would tell of what the customer allows. */}
        {!(plan.verdict === "on_time" && ahead.some(({ after }) => after > 0)) && (
          <b className={plan.verdict === "on_time" ? "good" : "warn"}>{VERDICT[plan.verdict]}</b>
        )}
        {plan.leaveBy && <span>Leave by {when(plan.leaveBy, undefined, now)}</span>}
      </div>
      {ahead.map(({ name, from, to, late, after, timezone }) => (
        <div key={`${name} ${from}`} className="row">
          <span>
            <b>{name}</b>
            {late > 0 && <small className="warn">{duration(late)} late</small>}
            {!late && after > 0 && <small>{duration(after)} after</small>}
          </span>
          <span>
            {when(from, timezone, now)}
            {to && ` to ${when(to, timezone, now)}`}
          </span>
        </div>
      ))}
      {plan.warnings
        .filter(({ code }) => !(moved && code === "truck_moved"))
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
  const { hours, unusable } = useHours();
  if (!hours && (!unusable || unusable === "none")) return null;
  return (
    <section className="card list" aria-label="Hours">
      <Link className="row" to="/hours">
        <b>Hours</b>
        {hours ? (
          <span>
            {duration(hours.drive)} drive
            {!isFresh(hours, now) && <small>As of {when(hours.at, undefined, now)}</small>}
            {hours.estimate && <small>Estimated</small>}
          </span>
        ) : (
          <span className="warn">Update them</span>
        )}
      </Link>
    </section>
  );
}
