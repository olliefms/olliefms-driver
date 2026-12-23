import { can } from "@olliefms/sdk";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { useApp, useMe, useTitle } from "../context.js";
import { type Entry, outbox } from "../outbox.js";
import { Back, Plain } from "../shell/Shell.js";
import { useUnsaved } from "../ui/unsaved.js";
import { sameUnit, TRAILER } from "./model.js";
import { useTruck } from "./queries.js";
import { hook } from "./record.js";

type Whose = "fleet" | "carrier" | "customer" | "other";
const WHOSE: [Whose, string][] = [
  ["fleet", "Ours"],
  ["carrier", "A carrier's"],
  ["customer", "A customer's"],
  ["other", "Other"],
];
const SHOWN = 8;

export function HookPage() {
  useTitle("Hook a trailer");
  const { client } = useApp().session;
  const me = useMe();
  const go = useNavigate();
  const { truck: all } = useTruck();
  // One the server didn't know, to be told more about.
  const before = (useLocation().state as { entry?: Entry } | null)?.entry;
  const [unit, setUnit] = useState(before?.what.kind === "hook" ? before.what.unit : "");
  const [whose, setWhose] = useState<Whose>(before ? "carrier" : "fleet");
  const [owner, setOwner] = useState("");
  const [type, setType] = useState("dry_van");
  useUnsaved(!!unit);
  const { data = [] } = useQuery({
    queryKey: ["truck", "available"],
    enabled: can(me, "me.availableTrailers"),
    queryFn: async () => (await client.me.availableTrailers()).items,
  });
  if (!all) return null;
  const { truck, trailers } = all;
  if (!truck || !can(me, "me.hookTrailers")) return <Plain title="You can't hook a trailer now" />;
  const typed = unit.trim();
  const free = data.filter(({ id }) => !trailers.some((one) => one.id === id));
  const matches = free.filter(({ unitNumber }) => unitNumber.toLowerCase().includes(typed.toLowerCase()));
  const done = async (what: Omit<Parameters<typeof hook>[0], "truck">) => {
    if (before) await outbox.takeBack(before.id);
    await hook({ truck: truck.id, ...what });
    go("/truck");
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!typed) return;
        const only = matches.filter(({ unitNumber }) => sameUnit(unitNumber, typed));
        const [one] = only;
        // The one meant is in the list, and there is no other of that number.
        if (whose === "fleet" && one && only.length === 1)
          return void done({ unit: one.unitNumber, type: one.type, trailer: { trailerId: one.id } });
        const ownerName = owner.trim();
        if (whose !== "fleet" && !ownerName) return;
        void done({
          unit: typed,
          type: whose === "fleet" ? null : type,
          trailer:
            whose === "fleet"
              ? { unitNumber: typed }
              : { unitNumber: typed, ownerName, ownership: whose, type: type as "dry_van" },
        });
      }}
    >
      <Back to="/truck" />
      <h1>Hook a trailer</h1>
      <label className="field">
        Trailer number
        <input
          value={unit}
          required
          maxLength={40}
          autoComplete="off"
          autoCapitalize="characters"
          onChange={(e) => setUnit(e.target.value.trimStart())}
        />
      </label>
      {matches.length > 0 && whose === "fleet" && (
        <section className="card list" aria-label="Trailers not hooked">
          {matches.slice(0, SHOWN).map((one) => (
            <button
              key={one.id}
              type="button"
              className="row sets"
              onClick={() =>
                void done({ unit: one.unitNumber, type: one.type, trailer: { trailerId: one.id } })
              }
            >
              <span>
                <b>{one.unitNumber}</b>
                <small>{[TRAILER[one.type] ?? one.type, one.ownerName].filter(Boolean).join(", ")}</small>
              </span>
              <span>Hook</span>
            </button>
          ))}
        </section>
      )}
      {typed && (
        <>
          <fieldset className="chips two">
            <legend>Whose trailer?</legend>
            {WHOSE.map(([value, label]) => (
              <label key={value}>
                <input type="radio" name="whose" checked={whose === value} onChange={() => setWhose(value)} />
                <span>{label}</span>
              </label>
            ))}
          </fieldset>
          {whose !== "fleet" && (
            <>
              <label className="field">
                Owner
                <input
                  value={owner}
                  required
                  maxLength={200}
                  autoComplete="off"
                  onChange={(e) => setOwner(e.target.value.trimStart())}
                />
              </label>
              <label className="field">
                Type
                <select value={type} onChange={(e) => setType(e.target.value)}>
                  {Object.entries(TRAILER).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
          <button type="submit" className="button go big">
            Hook {typed}
          </button>
        </>
      )}
    </form>
  );
}
