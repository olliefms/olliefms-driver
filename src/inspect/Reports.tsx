import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { useApp, useEntries, useMe, useNow, useTitle } from "../context.js";
import { can, whyNot } from "../may.js";
import { outbox } from "../outbox.js";
import { PaperPages } from "../scan/PaperPage.js";
import { Back, Plain } from "../shell/Shell.js";
import { saySending } from "../shell/said.js";
import { when } from "../time.js";
import { useTruck } from "../truck/queries.js";
import { Pdf } from "../ui/Pdf.js";
import { keptInspection } from "./draft.js";
import { asked, CONDITION, KIND, nameOf, type Report, toSign } from "./model.js";
import { useInspection, useReports } from "./queries.js";

/** What is to be signed or done, for the truck's page and the trip's. */
export function useDuties() {
  const me = useMe();
  const now = useNow();
  const entries = useEntries();
  const { truck: all } = useTruck();
  const { data: form } = useInspection();
  const { data: reports } = useReports();
  const waiting = entries.flatMap(({ what }) => (what.kind === "inspection" ? [what.report] : []));
  const truck = all?.truck?.id;
  const may = can(me, "me.submitInspection") && !!form && !!truck;
  return {
    may,
    toSign: can(me, "me.reviewInspection") ? toSign(form, me.driverProfileId, entries) : [],
    // Until it is known what was signed, nothing is asked for.
    ask: may && reports ? asked(form, [...reports, ...waiting], truck, now) : undefined,
    begun: may && keptInspection(me.id, entries, now) !== undefined,
  };
}

export function InspectionRows() {
  const { may, toSign, ask, begun } = useDuties();
  const me = useMe();
  return (
    <>
      <SignRows reports={toSign} />
      {may && (
        <Link className="row sets" to="/truck/inspect" state={{ kind: ask }}>
          <b>{ask ? `${KIND[ask]} inspection` : "Inspection"}</b>
          <span>{begun ? "Continue" : "Start"}</span>
        </Link>
      )}
      {can(me, "me.inspections") && (
        <Link className="row sets" to="/truck/inspections">
          <b>Past inspections</b>
          <span>Open</span>
        </Link>
      )}
    </>
  );
}

export function SignRows({ reports }: { reports: Report[] }) {
  const now = useNow();
  return reports.map((one) => (
    <Link key={one.id} className="row" to={`/truck/inspections/${one.id}`}>
      <span>
        <b>Defects on the last inspection</b>
        <small>
          {one.signature.name}, {when(one.inspectedAt, undefined, now)}
        </small>
      </span>
      <span className="warn">Read and sign</span>
    </Link>
  ));
}

const worst = ({ units }: Report) =>
  (["unsafe", "defects", "satisfactory"] as const).find((one) => units.some((u) => u.condition === one)) ??
  "satisfactory";

export function Reports() {
  useTitle("Past inspections");
  const now = useNow();
  const entries = useEntries();
  const { data, error } = useReports();
  const me = useMe();
  if (!can(me, "me.inspections"))
    return <Plain title={whyNot(me, "me.inspections", "You can't open this")} />;
  if (!data)
    return error ? (
      <Plain title="Can't open your inspections">{<p>{error.message}</p>}</Plain>
    ) : (
      <p className="dim">Loading…</p>
    );
  const waiting = entries.filter(({ what }) => what.kind === "inspection");
  return (
    <>
      <Back to="/truck" />
      <h1>Past inspections</h1>
      <section className="card list" aria-label="Inspections">
        {!data.length && !waiting.length && <p>None yet.</p>}
        {waiting.map(({ id, what, problem }) => (
          <Link key={id} className="row" to="/unsent">
            <b>{what.kind === "inspection" && what.words}</b>
            <span className="warn">{problem ? "Not accepted" : "Waiting to send"}</span>
          </Link>
        ))}
        {data.map((one) => (
          <Link key={one.id} className="row" to={`/truck/inspections/${one.id}`}>
            <span>
              <b>
                {KIND[one.kind]}, {when(one.inspectedAt, undefined, now)}
              </b>
              <small>{one.units.map(nameOf).join(", ")}</small>
            </span>
            <span className={worst(one) === "satisfactory" ? "" : "warn"}>{CONDITION[worst(one)]}</span>
          </Link>
        ))}
      </section>
    </>
  );
}

const RESULT: Record<string, string> = {
  ok: "OK",
  defect: "Defect",
  not_applicable: "N/A",
  not_answered: "Not answered",
};

export function ReportPage() {
  const { report: id } = useParams();
  const { client } = useApp().session;
  const me = useMe();
  const now = useNow();
  const entries = useEntries();
  const { data: form, dataUpdatedAt, error } = useInspection();
  const { data: reports, error: noList } = useReports();
  const live = form?.toReview.find((one) => one.id === id) ?? reports?.find((one) => one.id === id);
  /** What the driver is signing for: from the first letter of their name on, it no longer changes. */
  const [held, setHeld] = useState<{ report: Report; readAt: number }>();
  const report = held?.report ?? live;
  useTitle("Inspection");
  if (!can(me, "me.inspections"))
    return <Plain title={whyNot(me, "me.inspections", "You can't open this")} />;
  if (!report) {
    if ((!form && !error) || (!reports && !noList)) return <p className="dim">Loading…</p>;
    return (
      <Plain title="Can't open this inspection">
        <p>{(error ?? noList)?.message ?? "It is no longer about your truck or trailer."}</p>
      </Plain>
    );
  }
  const signs = held || toSign(form, me.driverProfileId, entries).some((one) => one.id === id);
  return (
    <>
      <Back to={signs ? "/truck" : "/truck/inspections"} />
      <div>
        <h1>{KIND[report.kind]} inspection</h1>
        <small>
          {[
            when(report.inspectedAt, undefined, now),
            `truck ${report.truckUnitNumber}`,
            report.odometer !== null && `${report.odometer.toLocaleString("en-US")} mi`,
          ]
            .filter(Boolean)
            .join(", ")}
        </small>
      </div>
      {report.units.map((unit) => (
        <section key={unit.unitId} className="card list" aria-label={nameOf(unit)}>
          <h2>
            {nameOf(unit)}
            {unit.plate && `, plate ${unit.plate} ${unit.plateState ?? ""}`}
          </h2>
          <p className={unit.condition === "satisfactory" ? "" : "warn"}>{CONDITION[unit.condition]}</p>
          {unit.defects.map((one) => (
            <div key={one.defectId} className="row">
              <span>
                <b>{one.itemLabel ?? "Reported before"}</b>
                <span className="says">{one.description}</span>
                {one.note && <span className="says">{one.note}</span>}
                {one.unsafe && <small className="warn">Not safe to drive</small>}
                {one.certification?.note && <small>{one.certification.note}</small>}
                {one.documentIds.length > 0 && <Photos ids={one.documentIds} />}
              </span>
              {one.certification ? (
                <span className="good">
                  {one.certification.resolution === "repaired" ? "Repaired" : "No repair needed"}
                  <small>
                    {[one.certification.byName, when(one.certification.at, undefined, now)]
                      .filter(Boolean)
                      .join(", ")}
                  </small>
                </span>
              ) : (
                <span className="warn">Not repaired</span>
              )}
            </div>
          ))}
          <details className="dim">
            <summary>All items</summary>
            {unit.items.map(({ key, label, result }) => (
              <div key={key} className="row">
                <span>{label}</span>
                <span>{RESULT[result]}</span>
              </div>
            ))}
          </details>
          {unit.reviews.map(({ name, at }) => (
            <p key={`${name} ${at}`} className="dim">
              Read and signed by {name}, {when(at, undefined, now)}
            </p>
          ))}
        </section>
      ))}
      {report.notes && <p className="card notes">{report.notes}</p>}
      <section className="card">
        <p>{report.signature.statement}</p>
        <p>
          <b>{report.signature.name}</b>, {when(report.signature.at, undefined, now)}
        </p>
      </section>
      {signs && form && (
        <Sign
          key={report.id}
          report={report}
          statement={form.statements.review}
          hold={() => setHeld((was) => was ?? { report, readAt: dataUpdatedAt })}
          readAt={held?.readAt ?? dataUpdatedAt}
        />
      )}
      <Pdf name={`inspection-${report.truckUnitNumber}`} read={() => client.me.inspectionPdf(report.id)} />
    </>
  );
}

function Photos({ ids }: { ids: string[] }) {
  const [open, setOpen] = useState(false);
  return open ? (
    ids.map((id) => <PaperPages key={id} id={id} />)
  ) : (
    <button type="button" className="button" onClick={() => setOpen(true)}>
      {ids.length === 1 ? "Photos" : `Photos, ${ids.length}`}
    </button>
  );
}

function Sign(props: { report: Report; statement: string; hold: () => void; readAt: number }) {
  const { report, statement, hold, readAt } = props;
  const go = useNavigate();
  const [name, setName] = useState("");
  const [pressed, setPressed] = useState(false);
  return (
    <form
      className="card"
      onSubmit={(e) => {
        e.preventDefault();
        if (pressed) return;
        setPressed(true);
        // A phone whose clock is slow has still seen the repairs that are on screen.
        const seen = Math.max(
          ...report.units.flatMap(({ defects }) =>
            defects.map(({ certification }) => (certification ? Date.parse(certification.at) : 0)),
          ),
        );
        const now = Math.max(Date.now(), seen);
        void outbox
          .add({
            trip: "",
            tripNumber: "",
            stop: "",
            stopName: "",
            timezone: "",
            what: {
              kind: "review",
              inspection: report.id,
              words: report.units.map(nameOf).join(", "),
              signedName: name.trim(),
              reviewedAt: new Date(now).toISOString(),
              readAt: new Date(Math.max(Math.min(readAt, now), seen)).toISOString(),
            },
          })
          .then(() => {
            saySending();
            go("/truck");
          });
      }}
    >
      <p>{statement}</p>
      <label className="field">
        Sign with your full name
        <input
          required
          pattern=".*\S.*"
          autoComplete="off"
          maxLength={200}
          value={name}
          onChange={(e) => {
            hold();
            setName(e.target.value.trimStart());
          }}
        />
      </label>
      <button type="submit" className="button go big" disabled={pressed}>
        Sign
      </button>
    </form>
  );
}
