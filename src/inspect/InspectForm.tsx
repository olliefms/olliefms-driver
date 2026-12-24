import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { useMe, useNow, useTitle } from "../context.js";
import { can, whyNot } from "../may.js";
import { outbox, type Pages } from "../outbox.js";
import { clearDraft, handOver, readDraft, setDraft, useDraft } from "../scan/draft.js";
import { PageShots, tooMuch } from "../scan/PageShots.js";
import { Back, Plain } from "../shell/Shell.js";
import { saySending } from "../shell/said.js";
import { MINUTE, when } from "../time.js";
import { NoTruck } from "../truck/NoTruck.js";
import { useTruck } from "../truck/queries.js";
import { Sure } from "../ui/Sure.js";
import { forgetInspection, keepInspection, keptInspection, photosOf } from "./draft.js";
import {
  type Answer,
  type Answered,
  answered,
  begin,
  type Draft,
  isOther,
  isThere,
  KIND,
  type Kind,
  MOST_NOTES,
  nameOf,
  newlyKnown,
  restOk,
  type Sheet,
  stillThere,
  toReport,
  type Unit,
  wordsOf,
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
  /** Held from the first answer on: what is on the list then doesn't change under the driver's thumb. */
  const [held, setHeld] = useState(() => keptInspection(me.id, outbox.entries()));
  const [anew, setAnew] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: started over, it begins now
  const fresh = useMemo(
    () => form && equipment && begin(form, equipment, wanted),
    [form, equipment, wanted, anew],
  );
  const [resumed] = useState(!!held);
  useEffect(() => {
    // Of an inspection that was never signed. Photos the phone has no room for may still be of a signed one.
    if (!resumed && !outbox.loose()) void clearDraft(photosOf(me.id));
  }, [resumed, me.id]);
  if (!can(me, "me.submitInspection"))
    return <Plain title={whyNot(me, "me.submitInspection", "You can't sign an inspection")} />;
  const draft = held ?? fresh;
  if (!draft) {
    if (!equipment || !form) return <NoTruck error={error ?? noForm} />;
    return <Plain title="You're not in a truck">{<p>Dispatch puts you in one.</p>}</Plain>;
  }
  return (
    <Filling
      key={anew}
      draft={draft}
      begun={!!held}
      change={(next) => {
        setHeld(next);
        keepInspection(me.id, next);
      }}
      other={!!held && !!equipment && isOther(held, equipment)}
      added={held && form ? newlyKnown(held, form) : []}
      unread={form ? draft.units.filter(({ id }) => !form.units.some((one) => one.id === id)) : []}
      unsent={equipment?.trailers.filter(({ id }) => !id).map(({ unitNumber }) => unitNumber) ?? []}
      restart={() => {
        forgetInspection(me.id);
        void clearDraft(photosOf(me.id));
        setHeld(undefined);
        setAnew((was) => was + 1);
      }}
    />
  );
}

function Filling(props: {
  draft: Draft;
  begun: boolean;
  change: (draft: Draft) => void;
  other: boolean;
  added: ReturnType<typeof newlyKnown>;
  unread: Unit[];
  unsent: string[];
  restart: () => void;
}) {
  const { draft, begun, change, other, added, unread, unsent, restart } = props;
  const me = useMe();
  const now = useNow();
  const go = useNavigate();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const pressed = useRef(false);
  const latest = useRef(draft);
  latest.current = draft;
  const set = (part: Partial<Draft>) => {
    latest.current = { ...latest.current, ...part };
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
          const at = photosOf(me.id, draft.started, unit.id, key);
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
      (unit, item) => taken.get(photosOf(me.id, draft.started, unit, item)) ?? [],
    );
    const words = wordsOf(draft.kind, covered);
    const units = Object.fromEntries(covered.map(({ id, unitNumber }) => [id, unitNumber]));
    const { id } = await outbox.add(
      {
        trip: "",
        tripNumber: "",
        stop: "",
        stopName: "",
        timezone: "",
        what: { kind: "inspection", report, words, units, photos, draft: latest.current },
      },
      pages.length ? pages : undefined,
    );
    const safe = outbox.safe(id);
    // The form stays on the phone until the report is written down.
    void safe.then(() => {
      // Unless the next one is under way by now.
      const next = keptInspection(me.id, outbox.entries());
      if (!next || next.started === draft.started) forgetInspection(me.id);
    });
    for (const at of taken.keys()) void handOver(at, safe);
    saySending();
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
      <div>
        <h1>Inspection</h1>
        {begun && now - draft.started > 30 * MINUTE && (
          <small>Begun {when(draft.started, undefined, now)}</small>
        )}
      </div>
      {other && (
        <p className="warn box" role="alert">
          Your truck or trailers have changed since you began.
        </p>
      )}
      {added.length > 0 && (
        <div className="warn box" role="alert">
          {added.map(({ unit, known }) => (
            <p key={unit.id}>
              Reported since you began, {nameOf(unit)}:{" "}
              {known.map(({ description }) => description).join(", ")}
            </p>
          ))}
          <button
            type="button"
            className="button"
            onClick={() =>
              set({
                units: draft.units.map((unit) => ({
                  ...unit,
                  known: [...unit.known, ...(added.find((one) => one.unit.id === unit.id)?.known ?? [])],
                })),
              })
            }
          >
            Add to the list
          </button>
        </div>
      )}
      {unread.length > 0 && (
        <p className="warn">Defects reported before on {unread.map(nameOf).join(", ")} aren't loaded yet.</p>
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
                {!draft.sheets[unit.id]?.off && <i aria-hidden="true">✓</i>}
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
          started={draft.started}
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
  started: number;
  sheet: Sheet;
  change: (how: (was: Sheet) => Sheet) => void;
  busy: boolean;
  setBusy: (busy: boolean) => void;
}) {
  const { unit, started, sheet, change, busy, setBusy } = props;
  const heading = useRef<HTMLHeadingElement>(null);
  const left = Object.keys(restOk(unit, sheet).items).length > Object.keys(sheet.items).length;
  return (
    <section className="card list" aria-label={nameOf(unit)}>
      <h2 ref={heading} tabIndex={-1}>
        {nameOf(unit)}
      </h2>
      {unit.known.map(({ id, description, unsafe }) => {
        const there = isThere(sheet, id);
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
              value={there}
              required
              set={(there) => change((was) => stillThere(unit, was, id, there))}
            />
            {there && !unsafe && (
              <Safe
                name={`known ${id}`}
                of={description}
                value={sheet.known[id]?.safe}
                set={(safe) =>
                  change((was) => ({ ...was, known: { ...was.known, [id]: { ...was.known[id], safe } } }))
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
              set={(result) => change((was) => answered(was, key, { result }))}
            />
            {said?.result === "defect" && (
              <Defect
                unit={unit}
                item={key}
                label={label}
                started={started}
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
        <button
          type="button"
          className="button"
          onClick={() => {
            // The button goes, so the keyboard goes on from the card's top.
            heading.current?.focus({ preventScroll: true });
            change((was) => restOk(unit, was));
          }}
        >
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
  /** Its name, where the label alone is the same as others'. */
  says?: string;
  set: (value: T) => void;
}) {
  const { label, name, options, value, required = false, says, set } = props;
  return (
    <fieldset className="choice" aria-label={says}>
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

function Safe(props: { name: string; of: string; value?: boolean; set: (safe: boolean) => void }) {
  const { name, of, value, set } = props;
  return (
    <>
      <Choice
        label="Safe to drive?"
        says={`Safe to drive? ${of}`}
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
  label: string;
  started: number;
  said: Answer;
  sheet: Sheet;
  change: (how: (was: Sheet) => Sheet) => void;
  busy: boolean;
  setBusy: (busy: boolean) => void;
}) {
  const { unit, item, label, started, said, sheet, change, busy, setBusy } = props;
  const me = useMe();
  const at = photosOf(me.id, started, unit.id, item);
  const pages = useDraft(at);
  useEffect(() => {
    void readDraft(at);
  }, [at]);
  const answer = (part: Partial<Answer>) => change((was) => answered(was, item, part));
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
                onChange={() => answer({ same: one?.id })}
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
              aria-label={`What's wrong, ${label}`}
              maxLength={1000}
              value={said.words ?? ""}
              onChange={(e) => answer({ words: e.target.value.trimStart() })}
            />
          </label>
          <Safe name={`${unit.id} ${item}`} of={label} value={said.safe} set={(safe) => answer({ safe })} />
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
