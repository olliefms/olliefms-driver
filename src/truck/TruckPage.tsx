import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { useEntries, useMe, useNow, useTitle } from "../context.js";
import { KIND } from "../inspect/model.js";
import { InspectionRows, SignRows, useDuties } from "../inspect/Reports.js";
import { can, hasFeature } from "../may.js";
import { Back, Plain } from "../shell/Shell.js";
import { ago } from "../time.js";
import { currentStop } from "../trips/model.js";
import { useTrips } from "../trips/queries.js";
import { dayWords, defectName, dueWords, MOST, TRAILER, unitsOf, unseen } from "./model.js";
import { NoTruck } from "./NoTruck.js";
import { useMissing, useTruck } from "./queries.js";
import { drop, sawDefect } from "./record.js";

export function TruckPage() {
  useTitle("Truck");
  const me = useMe();
  const now = useNow();
  const entries = useEntries();
  const { truck: all, error } = useTruck();
  const { current } = useTrips();
  const lacks = useMissing();
  const heading = useRef<HTMLHeadingElement>(null);
  // The row under the thumb is another trailer's the moment one is dropped, and was another page's before this one.
  const [resting, setResting] = useState(true);
  useEffect(() => {
    if (!resting) return;
    const timer = setTimeout(() => setResting(false), 1_000);
    return () => clearTimeout(timer);
  }, [resting]);
  /** The button pressed goes, so the keyboard goes on from the top. */
  const gone = () => heading.current?.focus({ preventScroll: true });
  if (!all) return <NoTruck error={error} />;
  const { truck, trailers, defects = [] } = all;
  const due = hasFeature(me, "maintenance") ? (all.due ?? []) : [];
  if (!truck)
    return (
      <Plain title="You're not in a truck">
        <p>Dispatch puts you in one.</p>
      </Plain>
    );
  const stop = current && currentStop(current);
  const here = stop?.actualArrival ? (stop.facility?.id ?? null) : null;
  const mayHook = can(me, "me.hookTrailers");
  const toSee = new Set(can(me, "me.acknowledgeDefect") ? unseen(all, me, entries) : []);
  const waiting = entries.filter(({ what }) => what.kind === "defect");
  const out = [truck, ...trailers].filter(({ outOfService }) => outOfService);
  const dates = [
    ["Inspection due", truck.inspectionDueOn],
    ["Registration ends", truck.registrationExpiresOn],
  ] as const;
  return (
    <>
      <Back to="/more" />
      <div>
        <h1 ref={heading} tabIndex={-1}>
          Truck {truck.unitNumber}
        </h1>
        {truck.plate && (
          <small>
            Plate {truck.plate} {truck.plateState}
          </small>
        )}
      </div>
      {out.map(({ unitNumber, outOfServiceReason }) => (
        <p key={unitNumber} className="warn box">
          <b>{unitNumber} is out of service.</b> {outOfServiceReason}
        </p>
      ))}
      <section className="card list" aria-label="Trailers">
        {trailers.map(({ id, unitNumber, type, named }) => (
          <div key={id ?? unitNumber} className="row">
            <span>
              <b>Trailer {unitNumber}</b>
              {type && <small>{TRAILER[type] ?? type}</small>}
            </span>
            {mayHook && lacks?.off.some((one) => one.id === id) ? (
              // Dropped by itself, it would take what the trip calls for with it.
              <Link className="button" aria-label={`Drop ${unitNumber}`} to="/truck/hook">
                Drop
              </Link>
            ) : (
              mayHook && (
                <button
                  type="button"
                  className="button"
                  aria-label={`Drop ${unitNumber}`}
                  disabled={resting}
                  onClick={() => {
                    setResting(true);
                    gone();
                    void drop({
                      truck: truck.id,
                      unit: unitNumber,
                      type,
                      trailer: id,
                      named,
                      facility: here,
                    });
                  }}
                >
                  Drop
                </button>
              )
            )}
          </div>
        ))}
        <TripsTrailer />
        {mayHook && trailers.length < MOST && !(lacks && !trailers.length) ? (
          <Link className="row sets" to="/truck/hook">
            <b>{trailers.length ? "Another trailer" : "No trailer"}</b>
            <span>Hook</span>
          </Link>
        ) : (
          !trailers.length && !lacks && <p>No trailer</p>
        )}
      </section>
      {can(me, "me.inspections") && (
        <section className="card list" aria-label="Inspections">
          <InspectionRows />
        </section>
      )}
      {hasFeature(me, "maintenance") && (
        <section className="card list" aria-labelledby="defects">
          <h2 id="defects">Defects</h2>
          {defects.map((one) => (
            <div key={one.id} className="row">
              <span>
                <b>
                  {one.unitNumber}, {defectName(one.category)}
                </b>
                <span className={one.unsafe ? "says warn" : "says"}>
                  {one.unsafe && "Not safe to drive. "}
                  {one.description}
                </span>
                <small>
                  Reported {ago(one.reportedAt, now)}
                  {one.status === "scheduled" && ", repair scheduled"}
                </small>
              </span>
              {toSee.has(one) && (
                <button
                  type="button"
                  className="button go"
                  aria-label={`I've seen it: ${one.description}`}
                  onClick={() => {
                    gone();
                    void sawDefect(one.id, `${one.unitNumber}, ${one.description}`);
                  }}
                >
                  Seen
                </button>
              )}
            </div>
          ))}
          {waiting.map(({ id, what, problem }) => (
            <Link key={id} className="row" to="/unsent">
              <b>{what.kind === "defect" && `${what.unit}, ${defectName(what.category)}`}</b>
              <span className="warn">{problem ? "Not accepted" : "Waiting to send"}</span>
            </Link>
          ))}
          {can(me, "me.reportDefect") ? (
            <Link className="row sets" to="/truck/defect">
              <b>{defects.length + waiting.length ? "Another defect" : "None reported"}</b>
              <span>Report</span>
            </Link>
          ) : (
            !defects.length && <p>None reported</p>
          )}
        </section>
      )}
      <section className="card list" aria-label="Papers and service">
        {can(me, "me.permitBook") && (
          <Link className="row sets" to="/truck/permits">
            <b>Permit book</b>
            <span>Open</span>
          </Link>
        )}
        {dates.map(
          ([name, day]) =>
            day && (
              <div key={name} className="row">
                <b>{name}</b>
                <span>{dayWords(day)}</span>
              </div>
            ),
        )}
        {due.map((one) => (
          <div key={`${one.unitId} ${one.serviceId}`} className="row">
            <b>
              {one.serviceName}
              {one.unitKind === "trailer" && `, ${one.unitNumber}`}
            </b>
            <span>{dueWords(one)}</span>
          </div>
        ))}
      </section>
    </>
  );
}

/** What the trip calls for and the truck doesn't have. */
function TripsTrailer() {
  const me = useMe();
  const lacks = useMissing();
  if (!lacks) return null;
  const words = (
    <span>
      <b>Trailer {unitsOf(lacks.on)}</b>
      <small className="warn">For this trip, not hooked</small>
    </span>
  );
  return can(me, "me.hookTrailers") ? (
    <Link className="row sets" to="/truck/hook">
      {words}
      <span>Hook</span>
    </Link>
  ) : (
    <div className="row">{words}</div>
  );
}

/** On the trip's page: what the driver is pulling, and what has to be looked at before driving. */
export function TruckRow() {
  const me = useMe();
  const entries = useEntries();
  const { truck: all } = useTruck();
  const { toSign, ask, begun } = useDuties();
  if (!all?.truck) return null;
  const { truck, trailers } = all;
  const toSee = can(me, "me.acknowledgeDefect") ? unseen(all, me, entries).length : 0;
  return (
    <section className="card list" aria-label="Truck">
      <Link className="row" to="/truck">
        <span>
          <b>Truck {truck.unitNumber}</b>
          <small>
            {trailers.length
              ? `Trailer ${trailers.map((one) => one.unitNumber).join(", ")}`
              : "No trailer hooked"}
          </small>
        </span>
        {toSee > 0 && (
          <span className="warn">
            {toSee} {toSee === 1 ? "defect" : "defects"} to check
          </span>
        )}
      </Link>
      <TripsTrailer />
      <SignRows reports={toSign} />
      {(ask || begun) && (
        <Link className="row sets" to="/truck/inspect" state={{ kind: ask }}>
          <b>{ask ? `${KIND[ask]} inspection` : "Inspection"}</b>
          <span>{begun ? "Continue" : "Start"}</span>
        </Link>
      )}
    </section>
  );
}
