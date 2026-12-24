import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { useMe, useTitle } from "../context.js";
import { can, whyNot } from "../may.js";
import { type DefectCategory, type DefectOn, outbox } from "../outbox.js";
import { handOver, readDraft, setDraft, useDraft } from "../scan/draft.js";
import { PageShots, tooMuch } from "../scan/PageShots.js";
import { Back, Plain } from "../shell/Shell.js";
import { useUnsaved } from "../ui/unsaved.js";
import { DEFECTS } from "./model.js";
import { NoTruck } from "./NoTruck.js";
import { useTruck } from "./queries.js";
import { reportDefect } from "./record.js";

export function DefectForm() {
  useTitle("Report a defect");
  const me = useMe();
  const go = useNavigate();
  const { truck: all, error } = useTruck();
  const draft = `${me.id} defect`;
  const pages = useDraft(draft);
  const [busy, setBusy] = useState(false);
  const [chosen, setChosen] = useState<string>();
  const [category, setCategory] = useState<DefectCategory>();
  const [description, setDescription] = useState("");
  const [safe, setSafe] = useState<boolean>();
  const pressed = useRef(false);
  useEffect(() => {
    void readDraft(draft);
  }, [draft]);
  useUnsaved(!!category || !!description || !!pages?.length);
  if (!all) return <NoTruck error={error} />;
  const { truck, trailers } = all;
  if (!truck || !can(me, "me.reportDefect"))
    return <Plain title={whyNot(me, "me.reportDefect", "You can't report a defect now")} />;
  const units: [id: string, name: string, unit: string, on: DefectOn][] = [
    [truck.id, `Truck ${truck.unitNumber}`, truck.unitNumber, { truckId: truck.id }],
  ];
  // One the server doesn't have yet can't be named to it.
  for (const { id, unitNumber } of trailers)
    if (id) units.push([id, `Trailer ${unitNumber}`, unitNumber, { trailerId: id }]);
  const unit = units.find(([id]) => id === chosen) ?? (units.length === 1 ? units[0] : undefined);
  const problem = tooMuch(pages ?? []);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const words = description.trim();
        if (!unit || !category || !words || safe === undefined || problem || pressed.current) return;
        pressed.current = true;
        void reportDefect(
          { on: unit[3], unit: unit[2], category, description: words, unsafe: !safe },
          pages ?? [],
        ).then(({ id }) => {
          void handOver(draft, outbox.safe(id));
          go("/truck");
        });
      }}
    >
      <Back to="/truck" />
      <h1>Report a defect</h1>
      {units.length > 1 && (
        <fieldset className="chips two">
          <legend>On</legend>
          {units.map(([id, name]) => (
            <label key={id}>
              <input
                type="radio"
                name="unit"
                required
                checked={chosen === id}
                onChange={() => setChosen(id)}
              />
              <span>{name}</span>
            </label>
          ))}
        </fieldset>
      )}
      <fieldset className="chips three">
        <legend>Part</legend>
        {DEFECTS.map(([value, label]) => (
          <label key={value}>
            <input
              type="radio"
              name="category"
              required
              checked={category === value}
              onChange={() => setCategory(value)}
            />
            <span>{label}</span>
          </label>
        ))}
      </fieldset>
      <label className="field">
        What's wrong
        <textarea
          rows={2}
          required
          maxLength={1000}
          value={description}
          onChange={(e) => setDescription(e.target.value.trimStart())}
        />
      </label>
      <fieldset className="chips two">
        <legend>Safe to drive?</legend>
        {([true, false] as const).map((value) => (
          <label key={`${value}`}>
            <input
              type="radio"
              name="safe"
              required
              checked={safe === value}
              onChange={() => setSafe(value)}
            />
            <span>{value ? "Yes" : "No"}</span>
          </label>
        ))}
      </fieldset>
      {safe === false && <p className="warn box">This takes it out of service.</p>}
      {can(me, "documents.create") && pages && (
        <PageShots
          pages={pages}
          change={(how) => void setDraft(draft, how)}
          busy={busy}
          setBusy={setBusy}
          extra
        />
      )}
      <button type="submit" className="button go big" disabled={busy}>
        Send
      </button>
    </form>
  );
}
