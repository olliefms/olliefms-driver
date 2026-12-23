import { can } from "@olliefms/sdk";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { useApp, useMe, useTitle } from "../context.js";
import type { Entry, Known } from "../outbox.js";
import { Back, Plain } from "../shell/Shell.js";
import { currentStop } from "../trips/model.js";
import { useTrips } from "../trips/queries.js";
import { useUnsaved } from "../ui/unsaved.js";
import { MOST, sameUnit, TRAILER, unitsOf } from "./model.js";
import { NoTruck } from "./NoTruck.js";
import { useMissing, useTruck } from "./queries.js";
import { drop, hook, swap, swapWords, undo } from "./record.js";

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
  const { truck: all, error } = useTruck();
  // One the server didn't know, to be told more about.
  const before = (useLocation().state as { entry?: Entry } | null)?.entry;
  const [unit, setUnit] = useState(before?.what.kind === "hook" ? before.what.unit : "");
  const [whose, setWhose] = useState<Whose>(before ? "carrier" : "fleet");
  const [owner, setOwner] = useState("");
  const [type, setType] = useState("dry_van");
  const [already, setAlready] = useState(false);
  const lacks = useMissing();
  const { current } = useTrips();
  // A second tap on the row that led here doesn't hook it.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setReady(true), 700);
    return () => clearTimeout(timer);
  }, []);
  const typed = unit.trim();
  useUnsaved(!!unit);
  const { data = [] } = useQuery({
    queryKey: ["truck", "available", typed],
    placeholderData: keepPreviousData,
    enabled: can(me, "me.availableTrailers"),
    queryFn: async () => (await client.me.availableTrailers(typed ? { unit: typed, limit: 100 } : {})).items,
  });
  if (!all) return <NoTruck error={error} />;
  const { truck, trailers } = all;
  if (!truck || !can(me, "me.hookTrailers")) return <Plain title="You can't hook a trailer now" />;
  const free = data.filter(({ id }) => !trailers.some((one) => one.id === id));
  const matches = free.filter(({ unitNumber }) => unitNumber.toLowerCase().startsWith(typed.toLowerCase()));
  const done = async (what: Omit<Parameters<typeof hook>[0], "truck">) => {
    if (before) await undo(before);
    await hook({ truck: truck.id, ...what });
    go("/truck");
  };
  const stop = current && currentStop(current);
  const here = stop?.actualArrival ? (stop.facility?.id ?? null) : null;
  const pull = (off: Known[]) => {
    if (!lacks) return;
    setReady(false);
    void swap({ truck: truck.id, on: lacks.on, off, order: lacks.order, facility: here }).then(() =>
      go("/truck"),
    );
  };
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!typed) return;
        const on = whose === "fleet" && trailers.some(({ unitNumber }) => sameUnit(unitNumber, typed));
        setAlready(on);
        if (on) return;
        const one = matches.find(
          ({ unitNumber, ownership }) => ownership === "fleet" && sameUnit(unitNumber, typed),
        );
        if (whose === "fleet" && one)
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
      {lacks && !before && (
        <section className="card" aria-label="For this trip">
          <small className="dim">For this trip</small>
          {lacks.off.length === 0 ? (
            <button type="button" className="button go big" disabled={!ready} onClick={() => pull([])}>
              Hook {unitsOf(lacks.on)}
            </button>
          ) : (
            // The trip may be wrong, and the trailer on the truck right: none of these goes before the others.
            <>
              <button type="button" className="button" disabled={!ready} onClick={() => pull(lacks.off)}>
                {swapWords(lacks)}
              </button>
              {trailers.length + lacks.on.length <= MOST && (
                <button type="button" className="button" disabled={!ready} onClick={() => pull([])}>
                  Hook {unitsOf(lacks.on)}, keep {unitsOf(lacks.off)}
                </button>
              )}
              {lacks.off.map(({ id, unit }) => (
                <button
                  key={id}
                  type="button"
                  className="button"
                  disabled={!ready}
                  onClick={() => {
                    setReady(false);
                    const one = trailers.find((one) => one.id === id);
                    if (one)
                      void drop({
                        truck: truck.id,
                        unit,
                        type: one.type,
                        trailer: id,
                        named: one.named,
                        facility: here,
                      }).then(() => go("/truck"));
                  }}
                >
                  Only drop {unit}
                </button>
              ))}
            </>
          )}
        </section>
      )}
      <label className="field">
        {lacks && !before ? "Another trailer number" : "Trailer number"}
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
          {already && (
            <p className="warn box" role="alert">
              Trailer {typed} is hooked already.
            </p>
          )}
          <button type="submit" className="button go big">
            Hook {typed}
          </button>
        </>
      )}
    </form>
  );
}
