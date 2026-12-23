import { can } from "@olliefms/sdk";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { useMe, useTitle } from "../context.js";
import { outbox, type Pages } from "../outbox.js";
import { clearDraft, handOver, readDraft, setDraft, useDraft } from "../scan/draft.js";
import { PageShots, tooMuch } from "../scan/PageShots.js";
import { Back, Plain } from "../shell/Shell.js";
import { say } from "../shell/said.js";
import { NoTruck } from "../truck/NoTruck.js";
import { useTruck } from "../truck/queries.js";
import { Sure } from "../ui/Sure.js";
import { keepInspection, keptInspection, photosOf } from "./draft.js";
import {
  type Answer,
  type Answered,
  begin,
  type Draft,
  isOther,
  KIND,
  type Kind,
  MOST_NOTES,
  nameOf,
  restOk,
  type Sheet,
  stillThere,
  toReport,
  type Unit,
} from "./model.js";
import { useInspection } from "./queries.js";

const RESULTS: [Answered, string][] = [
  ["ok", "OK"],
  ["defect", "Defect"],
  ["not_applicable", "N/A"],
];

export function InspectForm() {
  useTitle("Inspection");
  const me = useMe();
  const wanted = (useLocation().state as { kind?: Kind } | null)?.kind ?? "pre_trip";
  const { truck: equipment, error } = useTruck();
  const { data: form, error: noForm } = useInspection();
  const [draft, setDraftNow] = useState(() => keptInspection(me.id));
  const [anew, setAnew] = useState(0);
  const change = (next: Draft) => {
    setDraftNow(next);
    keepInspection(me.id, next);
  };
  if (!can(me, "me.submitInspection")) return <Plain title="You can't sign an inspection" />;
  let first = draft;
  if (!first) {
    if (!equipment || !form) return <NoTruck error={error ?? noForm} />;
    if (!equipment.truck)
      return <Plain title="You're not in a truck">{<p>Dispatch puts you in one.</p>}</Plain>;
    first = begin(form, equipment, wanted);
  }
  if (!first) return null;
  return (
    <Filling
      key={anew}
      // Held from here on: what is on the list doesn't change under the driver's thumb.
      first={first}
      change={change}
      other={!!draft && !!equipment && isOther(draft, equipment)}
      unsent={equipment?.trailers.filter(({ id }) => !id).map(({ unitNumber }) => unitNumber) ?? []}
      restart={() => {
        keepInspection(me.id, undefined);
        void clearDraft(photosOf(me.id));
        setDraftNow(undefined);
        setAnew((was) => was + 1);
      }}
    />
  );
}

function Filling(props: {
  first: Draft;
  change: (draft: Draft) => void;
  other: boolean;
  unsent: string[];
  restart: () => void;
}) {
  const { first, change, other, unsent, restart } = props;
  const me = useMe();
  const go = useNavigate();
  const [draft, setNow] = useState(first);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const pressed = useRef(false);
  const latest = useRef(draft);
  const set = (part: Partial<Draft>) => {
    latest.current = { ...latest.current, ...part };
    setNow(latest.current);
    change(latest.current);
  };
  const setSheet = (unit: string, how: (was: Sheet) => Sheet) => {
    const was = latest.current.sheets;
    set({ sheets: { ...was, [unit]: how(was[unit] ?? { items: {}, known: {} }) } });
  };
  const covered = draft.units.filter(({ id }) => !draft.sheets[id]?.off);
  const send = async () => {
    if (!covered.length) return setProblem("Choose what you inspected.");
    if (pressed.current) return;
    pressed.current = true;
    const taken = new Map<string, Pages>();
    for (const unit of covered)
      for (const { key } of unit.items)
        if (draft.sheets[unit.id]?.items[key]?.result === "defect") {
          const at = photosOf(me.id, unit.id, key);
          const pages = await readDraft(at);
          if (tooMuch(pages)) {
            pressed.current = false;
            return setProblem("A defect has too many photos.");
          }
          if (pages.length) taken.set(at, pages);
        }
    const { report, photos, pages } = toReport(
      latest.current,
      name,
      (unit, item) => taken.get(photosOf(me.id, unit, item)) ?? [],
    );
    const words = `${KIND[draft.kind]}, ${covered.map(nameOf).join(", ")}`;
    const units = Object.fromEntries(covered.map(({ id, unitNumber }) => [id, unitNumber]));
    const { id } = await outbox.add(
      {
        trip: "",
        tripNumber: "",
        stop: "",
        stopName: "",
        timezone: "",
        what: { kind: "inspection", report, words, units, photos },
      },
      pages.length ? pages : undefined,
    );
    const safe = outbox.safe(id);
    // The form stays on the phone until the report is written down.
    void safe.then(() => {
      if (keptInspection(me.id)?.started === draft.started) keepInspection(me.id, undefined);
    });
    for (const at of taken.keys()) void handOver(at, safe);
    say(navigator.onLine ? "Sending" : "Saved, sends when you have signal");
    go("/truck");
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      <Back to="/truck" />
      <h1>Inspection</h1>
      {other && (
        <p className="warn box" role="alert">
          Your truck or trailers have changed since you began.
        </p>
      )}
      <fieldset className="chips two" aria-label="Kind">
        {(["pre_trip", "post_trip"] as const).map((kind) => (
          <label key={kind}>
            <input type="radio" name="kind" checked={draft.kind === kind} onChange={() => set({ kind })} />
            <span>{KIND[kind]}</span>
          </label>
        ))}
      </fieldset>
      {draft.units.length > 1 && (
        <fieldset className="chips two">
          <legend>Inspected</legend>
          {draft.units.map((unit) => (
            <label key={unit.id}>
              <input
                type="checkbox"
                checked={!draft.sheets[unit.id]?.off}
                onChange={(e) => setSheet(unit.id, (was) => ({ ...was, off: !e.target.checked }))}
              />
              <span>
                {draft.sheets[unit.id]?.off ? "" : "✓ "}
                {nameOf(unit)}
              </span>
            </label>
          ))}
        </fieldset>
      )}
      {unsent.length > 0 && (
        <p className="warn">Trailer {unsent.join(", ")} can be inspected here once it is sent.</p>
      )}
      {covered.map((unit) => (
        <UnitCard
          key={unit.id}
          unit={unit}
          sheet={draft.sheets[unit.id] ?? { items: {}, known: {} }}
          change={(how) => setSheet(unit.id, how)}
          busy={busy}
          setBusy={setBusy}
        />
      ))}
      {covered.some(({ kind }) => kind === "truck") && (
        <label className="field">
          Odometer (optional)
          <input
            inputMode="numeric"
            autoComplete="off"
            maxLength={7}
            value={draft.odometer}
            onChange={(e) => set({ odometer: e.target.value.replace(/\D/g, "") })}
          />
        </label>
      )}
      <label className="field">
        Notes (optional)
        <textarea
          rows={2}
          maxLength={MOST_NOTES}
          value={draft.notes}
          onChange={(e) => set({ notes: e.target.value })}
        />
      </label>
      <section className="card">
        <p>{draft.statements[draft.kind]}</p>
        <label className="field">
          Sign with your full name
          <input
            required
            pattern=".*\S.*"
            autoComplete="off"
            maxLength={200}
            value={name}
            onChange={(e) => setName(e.target.value.trimStart())}
          />
        </label>
      </section>
      {problem && (
        <p className="warn box" role="alert">
          {problem}
        </p>
      )}
      <button type="submit" className="button go big" disabled={busy}>
        Sign and send
      </button>
      <Sure ask="Start over" act="Start over" go={restart} />
    </form>
  );
}

function UnitCard(props: {
  unit: Unit;
  sheet: Sheet;
  change: (how: (was: Sheet) => Sheet) => void;
  busy: boolean;
  setBusy: (busy: boolean) => void;
}) {
  const { unit, sheet, change, busy, setBusy } = props;
  const answer = (key: string, next: Answer) =>
    change((was) => ({ ...was, items: { ...was.items, [key]: next } }));
  const left = unit.items.some(({ key }) => key !== "other" && !sheet.items[key]);
  return (
    <section className="card list" aria-label={nameOf(unit)}>
      <h2>{nameOf(unit)}</h2>
      {unit.known.map(({ id, description, unsafe }) => {
        const said = sheet.known[id];
        return (
          <div key={id} className="check">
            <Choice
              label={
                <>
                  <small>Reported before</small>
                  {description}
                  {unsafe && <small className="warn">Not safe to drive</small>}
                </>
              }
              name={`known ${id}`}
              options={[
                [true, "Still there"],
                [false, "Gone"],
              ]}
              value={said?.there}
              required
              set={(there) => change((was) => stillThere(unit, was, id, there))}
            />
            {said?.there && !unsafe && (
              <Safe
                name={`known ${id}`}
                value={said.safe}
                set={(safe) =>
                  change((was) => ({ ...was, known: { ...was.known, [id]: { there: true, safe } } }))
                }
              />
            )}
          </div>
        );
      })}
      {unit.items.map(({ key, label, required }) => {
        const said = sheet.items[key];
        return (
          <div key={key} className="check">
            <Choice
              label={label}
              name={`${unit.id} ${key}`}
              options={RESULTS}
              value={said?.result}
              required={required}
              set={(result) => answer(key, { ...said, result })}
            />
            {said?.result === "defect" && (
              <Defect
                unit={unit}
                item={key}
                said={said}
                sheet={sheet}
                change={change}
                busy={busy}
                setBusy={setBusy}
              />
            )}
          </div>
        );
      })}
      {left && (
        <button type="button" className="button" onClick={() => change((was) => restOk(unit, was))}>
          The rest is OK
        </button>
      )}
    </section>
  );
}

function Choice<T extends string | boolean>(props: {
  label: ReactNode;
  name: string;
  options: [T, string][];
  value: T | undefined;
  required?: boolean;
  set: (value: T) => void;
}) {
  const { label, name, options, value, required = false, set } = props;
  return (
    <fieldset className="choice">
      <legend>{label}</legend>
      <div className="chips">
        {options.map(([one, words]) => (
          <label key={`${one}`}>
            <input
              type="radio"
              name={name}
              required={required}
              checked={value === one}
              onChange={() => set(one)}
            />
            <span>{words}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function Safe({ name, value, set }: { name: string; value?: boolean; set: (safe: boolean) => void }) {
  return (
    <>
      <Choice
        label="Safe to drive?"
        name={`safe ${name}`}
        options={[
          [true, "Yes"],
          [false, "No"],
        ]}
        value={value}
        required
        set={set}
      />
      {value === false && <p className="warn box">This takes it out of service.</p>}
    </>
  );
}

function Defect(props: {
  unit: Unit;
  item: string;
  said: Answer;
  sheet: Sheet;
  change: (how: (was: Sheet) => Sheet) => void;
  busy: boolean;
  setBusy: (busy: boolean) => void;
}) {
  const { unit, item, said, sheet, change, busy, setBusy } = props;
  const me = useMe();
  const at = photosOf(me.id, unit.id, item);
  const pages = useDraft(at);
  useEffect(() => {
    void readDraft(at);
  }, [at]);
  const answer = (part: Partial<Answer>) =>
    change((was) => ({
      ...was,
      items: { ...was.items, [item]: { ...(was.items[item] ?? { result: "defect" }), ...part } },
    }));
  // One defect stands under one item.
  const taken = new Set(Object.entries(sheet.items).map(([key, { same }]) => key !== item && same));
  const known = unit.known.filter(({ id }) => !taken.has(id));
  return (
    <div className="wrong">
      {known.length > 0 && (
        <fieldset className="chips">
          <legend>Which</legend>
          {[...known, undefined].map((one) => (
            <label key={one?.id ?? "new"}>
              <input
                type="radio"
                name={`same ${unit.id} ${item}`}
                checked={said.same === one?.id}
                onChange={() => {
                  if (one) change((was) => stillThere(unit, was, one.id, true));
                  answer({ same: one?.id });
                }}
              />
              <span>{one?.description ?? "A new one"}</span>
            </label>
          ))}
        </fieldset>
      )}
      {!said.same && (
        <>
          <label className="field">
            What's wrong
            <textarea
              rows={2}
              required
              maxLength={1000}
              value={said.words ?? ""}
              onChange={(e) => answer({ words: e.target.value.trimStart() })}
            />
          </label>
          <Safe name={`${unit.id} ${item}`} value={said.safe} set={(safe) => answer({ safe })} />
        </>
      )}
      {can(me, "documents.create") && pages && (
        <PageShots
          pages={pages}
          change={(how) => void setDraft(at, how)}
          busy={busy}
          setBusy={setBusy}
          extra
        />
      )}
    </div>
  );
}
