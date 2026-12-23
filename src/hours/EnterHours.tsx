import { can } from "@olliefms/sdk";
import { useState } from "react";
import { useNavigate } from "react-router";
import { useMe, useTitle } from "../context.js";
import { outbox } from "../outbox.js";
import { Back, Plain } from "../shell/Shell.js";
import { say } from "../shell/said.js";
import { boxValue, DAY, here, lastMomentOf, zoneName } from "../time.js";
import { useUnsaved } from "../ui/unsaved.js";
import { isResting, LASTS, MOST, minutesOf, STATUS, type Status } from "./model.js";

const CLOCKS = [
  ["drive", "Drive"],
  ["shift", "Shift"],
  ["cycle", "Cycle"],
  ["break", "Break (optional)"],
] as const;
type Clock = (typeof CLOCKS)[number][0];
type Typed = Record<Clock, [hours: string, minutes: string]>;
const EMPTY: Typed = { drive: ["", ""], shift: ["", ""], cycle: ["", ""], break: ["", ""] };

/** Read off the driver's own log. */
export function EnterHours() {
  useTitle("Enter hours");
  const me = useMe();
  const go = useNavigate();
  const [typed, setTyped] = useState(EMPTY);
  const [status, setStatus] = useState<Status>();
  /** What the box shows, and the moment itself where the driver pressed "Now". */
  const [since, setSince] = useState<{ box: string; at?: number }>({ box: "" });
  const [problem, setProblem] = useState<{ field: string; words: string }>();
  /** When the first of it was typed. The clocks on the log have run since. */
  const [started, setStarted] = useState<number>();
  useUnsaved(started !== undefined);
  if (!can(me, "hos.hours.create")) return <Plain title="You can't enter hours" />;
  const begin = () => setStarted((was) => was ?? Date.now());
  const wrong = (field: string, words: string) => {
    setProblem({ field, words });
    document.getElementById(field)?.focus();
  };
  const marks = (field: string) =>
    problem?.field === field ? { "aria-invalid": true, "aria-describedby": "problem" } : {};
  const send = () => {
    const now = Date.now();
    if (started !== undefined && now - started > LASTS) {
      setTyped(EMPTY);
      setStatus(undefined);
      setSince({ box: "" });
      setStarted(undefined);
      return wrong("drive", "You began this over 15 minutes ago. Read your log again.");
    }
    const left = (clock: Clock) => minutesOf(...typed[clock], MOST[clock]);
    const [drive, shift, cycle, untilBreak] = [left("drive"), left("shift"), left("cycle"), left("break")];
    if (drive === undefined) return wrong("drive", "Check drive.");
    if (shift === undefined) return wrong("shift", "Check shift.");
    if (cycle === undefined) return wrong("cycle", "Check cycle.");
    if (untilBreak === undefined && typed.break.some(Boolean)) return wrong("break", "Check break.");
    if (!status) return wrong("status", "Choose what you are doing now.");
    let start: number | undefined;
    if (isResting(status)) {
      const [day = "", time = ""] = since.box.split("T");
      start = since.at ?? (time ? lastMomentOf(day, time, here, now) : Number.NaN);
      if (!(start <= now && start > now - 60 * DAY)) return wrong("since", "Enter when your rest began.");
    }
    void outbox.add({
      trip: "",
      tripNumber: "",
      stop: "",
      stopName: "",
      timezone: "",
      what: {
        kind: "hours",
        hours: {
          status,
          asOf: new Date(now).toISOString(),
          driveMinutes: drive,
          windowMinutes: shift,
          cycleMinutes: cycle,
          ...(untilBreak === undefined ? {} : { breakMinutes: untilBreak }),
          ...(start === undefined ? {} : { restingSince: new Date(start).toISOString() }),
        },
      },
    });
    say(navigator.onLine ? "Sending" : "Saved, sends when you have signal");
    go("/hours");
  };
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        send();
      }}
    >
      <Back to="/hours" />
      <h1>Hours left on your log</h1>
      {CLOCKS.map(([clock, name]) => (
        <fieldset key={clock} className="left">
          <legend>{name}</legend>
          {(["h", "min"] as const).map((part, i) => (
            <label key={part}>
              <input
                id={i === 0 ? clock : undefined}
                {...marks(clock)}
                inputMode="numeric"
                autoComplete="off"
                maxLength={2}
                aria-label={`${name}, ${part === "h" ? "hours" : "minutes"}`}
                value={typed[clock][i]}
                onChange={(e) => {
                  const digits = e.target.value.replace(/\D/g, "");
                  begin();
                  setTyped((was) => ({
                    ...was,
                    [clock]: i === 0 ? [digits, was[clock][1]] : [was[clock][0], digits],
                  }));
                }}
              />
              {part}
            </label>
          ))}
        </fieldset>
      ))}
      <fieldset className="chips two">
        <legend>Now</legend>
        {(Object.entries(STATUS) as [Status, string][]).map(([value, label]) => (
          <label key={value}>
            <input
              type="radio"
              id={value === "driving" ? "status" : undefined}
              {...marks("status")}
              name="status"
              checked={status === value}
              onChange={() => {
                begin();
                setStatus(value);
                setSince({ box: "" });
              }}
            />
            <span>{label}</span>
          </label>
        ))}
      </fieldset>
      {status && isResting(status) && (
        <div className="field">
          <label htmlFor="since">Since ({zoneName(Date.now())})</label>
          <span className="beside">
            <input
              id="since"
              {...marks("since")}
              type="datetime-local"
              value={since.box}
              onChange={(e) => setSince({ box: e.target.value })}
            />
            <button
              type="button"
              className="button"
              onClick={() => {
                const at = Date.now();
                setSince({ box: boxValue(at, here), at });
              }}
            >
              Now
            </button>
          </span>
        </div>
      )}
      {problem && (
        <p id="problem" className="warn box" role="alert">
          {problem.words}
        </p>
      )}
      <button type="submit" className="button go big">
        Save
      </button>
    </form>
  );
}
