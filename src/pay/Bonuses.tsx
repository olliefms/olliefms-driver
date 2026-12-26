import { Link } from "react-router";
import { useMe, useTitle } from "../context.js";
import { can, whyNot } from "../may.js";
import { Back, Plain } from "../shell/Shell.js";
import { money } from "../ui/money.js";
import {
  anyOf,
  type Decided,
  goalOf,
  markOf,
  marks,
  nameOf,
  periodOf,
  type Running,
  rateOf,
  readingOf,
  running,
  type Score,
  useBonuses,
} from "./bonus.js";
import { dated } from "./model.js";

export function BonusPage() {
  useTitle("Bonuses");
  const me = useMe();
  const { data, error } = useBonuses();
  if (!me.driverProfileId || !can(me, "settlements.list"))
    return <Plain title={whyNot(me, "settlements.list", "You can't open this")} />;
  if (!data)
    return error ? (
      <Plain title="Can't open your bonuses">{<p>{error.message}</p>}</Plain>
    ) : (
      <p className="dim">Loading…</p>
    );
  if (!anyOf(data)) return <Plain title="No bonuses yet" />;
  const coming = data.current.filter(({ program }) => program.period === "event");
  return (
    <>
      <Back to="/pay" />
      <h1>Bonuses</h1>
      {running(data).map((one) => (
        <Progress key={`${one.program.id} ${one.key}`} one={one} />
      ))}
      {coming.length > 0 && (
        <section className="card list" aria-label="Coming up">
          <h2>Coming up</h2>
          {coming.map((one) => (
            <Line key={`${one.program.id} ${one.key}`} one={one} />
          ))}
        </section>
      )}
      {data.waiting.length > 0 && (
        <section className="card list" aria-label="In review">
          <h2>In review</h2>
          {data.waiting.map((one) => (
            <Line key={`${one.program.id} ${one.key}`} one={one} />
          ))}
        </section>
      )}
      {data.decided.length > 0 && (
        <section className="card list" aria-label="Decided">
          <h2>Decided</h2>
          {data.decided.map((one) => (
            <Decision key={one.id} one={one} />
          ))}
        </section>
      )}
    </>
  );
}

function Progress({ one: { program, from, to, rules, result } }: { one: Running }) {
  const { musts, extras, base, measured } = result;
  const list = marks(result);
  const against = list.filter(({ excused }) => excused === null).length;
  const title = `${program.name}, ${periodOf({ from, to })}`;
  const pays = base ?? rules?.base;
  return (
    <section className="card list" aria-label={title}>
      <h2>{title}</h2>
      {program.description && <p>{program.description}</p>}
      <div className="row">
        <b>So far</b>
        <span className="amount">
          {money(result.soFar)}
          {result.capped && <small>The most it pays</small>}
        </span>
      </div>
      {pays && (
        <div className="row">
          <span>
            Base
            <small>{rateOf(pays)}</small>
          </span>
          <span className="amount">{money(base?.amount ?? 0)}</span>
        </div>
      )}
      {musts.map(({ measure, goal, met }) => (
        <div key={`must ${measure}`} className="row">
          <span>
            {nameOf(measure)}
            <small>{goalOf(measure, goal)}, or no bonus</small>
          </span>
          <span className={met ? "good" : "warn"}>{readingOf(measure, measured)}</span>
        </div>
      ))}
      {extras.map(({ measure, goal, part, next }) => (
        <div key={`extra ${measure}`} className="row">
          <span>
            {nameOf(measure)}
            <small>
              {next
                ? `${goalOf(measure, next.goal)}: ${rateOf(next)}`
                : goal !== null && `${goalOf(measure, goal)} reached`}
            </small>
          </span>
          <span className={goal === null ? "" : "good"}>
            {readingOf(measure, measured)}
            {part && <small>+{money(part.amount)}</small>}
          </span>
        </div>
      ))}
      <Missing result={result} />
      {list.length > 0 && (
        <details>
          <summary>{against ? `Counted against you (${against})` : `Excused (${list.length})`}</summary>
          {list.map((mark, i) => {
            const { how, where } = markOf(mark);
            return (
              // biome-ignore lint/suspicious/noArrayIndexKey: two of them can be alike in all they say
              <div key={i} className="row">
                <span>
                  {how}
                  <small>{[where, dated(mark.day)].filter(Boolean).join(", ")}</small>
                </span>
                {mark.excused !== null && (
                  <span className="good">
                    Excused
                    <small>{mark.excused}</small>
                  </span>
                )}
              </div>
            );
          })}
        </details>
      )}
    </section>
  );
}

/** The one thing missing that a driver can send. */
function Missing({ result }: { result: Score }) {
  return result.waiting
    .filter((one) => one.for === "paperwork" && one.tripId && one.stopId)
    .map(({ tripId, tripNumber, stopId }) => (
      <Link key={stopId} className="row" to={`/trips/${tripId}/stops/${stopId}`}>
        <b className="warn">POD needed</b>
        <span>{tripNumber}</span>
      </Link>
    ));
}

/** One that is over and waits for the office, or whose day is still to come. */
function Line({ one: { program, from, to, result } }: { one: Running }) {
  const { event } = result;
  return (
    <>
      <div className="row">
        <span>
          {program.name}
          <small>
            {[periodOf({ from, to }), event?.on === "referral" && event.about].filter(Boolean).join(", ")}
          </small>
        </span>
        <span className="amount">
          {money(result.amount ?? result.soFar)}
          {result.amount === null && <small>So far</small>}
        </span>
      </div>
      <Missing result={result} />
    </>
  );
}

function Decision({ one }: { one: Decided }) {
  const says = (
    <>
      <span>
        {one.programName}
        <small>{periodOf(one)}</small>
        {one.reason && <small>Office: {one.reason}</small>}
      </span>
      {one.decision === "declined" ? (
        <span>Declined</span>
      ) : (
        <span className="amount">
          {money(one.amount)}
          <small>{one.settledOn ? (one.settledOn.number ?? "On a statement") : "Next statement"}</small>
        </span>
      )}
    </>
  );
  return one.settledOn ? (
    <Link className="row" to={`/pay/statements/${one.settledOn.id}`}>
      {says}
    </Link>
  ) : (
    <div className="row">{says}</div>
  );
}
