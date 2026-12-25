import { useState } from "react";
import { useApp, useMe, useTitle } from "../context.js";
import { can, whyNot } from "../may.js";
import { Back, Plain } from "../shell/Shell.js";
import { days as daysOf } from "../time.js";
import { Pdf } from "../ui/Pdf.js";
import { type AwayDay, awayPdf, byMonth, tally, uncounted, useAway, yearOf } from "./away.js";
import { dated, inYear } from "./model.js";

const COUNTS = { leaving: "Left home", full: "Full day", returning: "Came home" };

export function Away() {
  useTitle("Days away");
  const { client } = useApp().session;
  const me = useMe();
  const { data, error } = useAway();
  const [chosen, choose] = useState<number>();
  if (!me.driverProfileId || !can(me, "settlements.list"))
    return <Plain title={whyNot(me, "settlements.list", "You can't open this")} />;
  if (!data)
    return error ? (
      <Plain title="Can't open your days away">{<p>{error.message}</p>}</Plain>
    ) : (
      <p className="dim">Loading…</p>
    );
  const shown = data.find(({ year }) => year === chosen) ?? yearOf(data);
  if (!shown) return <Plain title="No days away yet" />;
  const { year, days } = shown;
  const { away, full, partial, review } = tally(days);
  const gaps = uncounted(shown);
  // A server that can't say what it counted: the first day it found at least hints at it.
  const first = shown.counted ? undefined : days.findLast(({ counts }) => counts);
  return (
    <>
      <Back to="/pay" />
      <div>
        <h1>Days away</h1>
        <p className="dim">
          {[
            `${daysOf(away)} in ${year}${first ? `, the first on ${dated(first.day)}` : ""}`,
            ...(full ? [`${full} full`] : []),
            ...(partial ? [`${partial} leaving or coming home`] : []),
          ].join(", ")}
          {review > 0 && `. ${review} of them in review`}
        </p>
        {gaps.length > 0 && (
          <p className="dim">
            {/* Not that they don't count: the office may have added days there by hand. */}
            Days may be missing:{" "}
            {gaps
              .map(({ from, to }) => (from === to ? inYear(from) : `${inYear(from)} to ${inYear(to)}`))
              .join(", ")}
          </p>
        )}
      </div>
      {data.length > 1 && (
        <fieldset className="chips two" aria-label="Year">
          {data.map((one) => (
            <label key={one.year}>
              <input type="radio" name="year" checked={one.year === year} onChange={() => choose(one.year)} />
              <span>{one.year}</span>
            </label>
          ))}
        </fieldset>
      )}
      <Pdf
        key={year}
        name={`Days-away-${year}`}
        read={() => awayPdf(client, me.driverProfileId as string, year)}
      />
      {byMonth(days).map(({ name, days }) => (
        <section key={name} className="card list" aria-label={name}>
          <h2>{name}</h2>
          {days.map((one) => (
            <Day key={one.day} one={one} />
          ))}
        </section>
      ))}
    </>
  );
}

function Day({ one }: { one: AwayDay }) {
  return (
    <div className="row">
      <span>
        <b>{dated(one.day)}</b>
        {one.place && one.counts !== "returning" && <small>{one.place}</small>}
        {one.correction?.reason && <small>Office: {one.correction.reason}</small>}
      </span>
      <span>
        {one.counts ? COUNTS[one.counts] : "Not away"}
        {one.needsReview && <small className="warn">In review</small>}
      </span>
    </div>
  );
}
