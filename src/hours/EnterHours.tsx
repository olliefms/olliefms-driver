import { can } from "@olliefms/sdk";
import { useState } from "react";
import { useNavigate } from "react-router";
import { useMe, useTitle } from "../context.js";
import { outbox } from "../outbox.js";
import { Back, Plain } from "../shell/Shell.js";
import { say } from "../shell/said.js";
import { boxValue, DAY, here, momentOf } from "../time.js";
import { useUnsaved } from "../ui/unsaved.js";
import { isResting, MOST, minutesOf, STATUS, type Status } from "./model.js";
import { useHours } from "./queries.js";

const CLOCKS = [
  ["drive", "Drive"],
  ["shift", "Shift"],
  ["cycle", "Cycle"],
] as const;
type Typed = Record<(typeof CLOCKS)[number][0], [hours: string, minutes: string]>;
const EMPTY: Typed = { drive: ["", ""], shift: ["", ""], cycle: ["", ""] };

/** Read off the driver's own log. */
export function EnterHours() {
  useTitle("Enter hours");
  const me = useMe();
  const go = useNavigate();
  const { hours } = useHours();
  const [typed, setTyped] = useState(EMPTY);
  const [status, setStatus] = useState<Status>();
  const [since, setSince] = useState<string>();
  const [problem, setProblem] = useState<string>();
  useUnsaved(!!status || typed !== EMPTY);
  if (!can(me, "hos.hours.create")) return <Plain title="You can't enter hours" />;
  // The same rest, where the driver only moved to or from the bunk's own kind of it. All of a sleeper rest
  // counts as in the berth, so off duty is not carried into it.
  const same =
    hours && (hours.status === status || (hours.status === "sleeper" && status === "off_duty"))
      ? hours.restingSince
      : null;
  const began = since ?? boxValue(same ? Date.parse(same) : Date.now(), here);
  const send = () => {
    const found = CLOCKS.map(([clock, name]) => ({ name, left: minutesOf(...typed[clock], MOST[clock]) }));
    const wrong = found.find(({ left }) => left === undefined);
    if (wrong) return setProblem(`Check ${wrong.name.toLowerCase()}.`);
    if (!status) return setProblem("Choose what you are doing now.");
    const now = Date.now();
    const [day = "", time = ""] = began.split("T");
    const start = momentOf(day, time, here);
    if (isResting(status) && !(start <= now && start > now - 14 * DAY))
      return setProblem("Check when your rest began.");
    const [drive = 0, shift = 0, cycle = 0] = found.map(({ left }) => left);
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
          ...(isResting(status) ? { restingSince: new Date(start).toISOString() } : {}),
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
                inputMode="numeric"
                autoComplete="off"
                maxLength={2}
                aria-label={`${name}, ${part === "h" ? "hours" : "minutes"}`}
                value={typed[clock][i]}
                onChange={(e) => {
                  const digits = e.target.value.replace(/\D/g, "");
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
              name="status"
              checked={status === value}
              onChange={() => {
                setStatus(value);
                setSince(undefined);
              }}
            />
            <span>{label}</span>
          </label>
        ))}
      </fieldset>
      {status && isResting(status) && (
        <label className="field">
          Since
          <input type="datetime-local" value={began} onChange={(e) => setSince(e.target.value)} />
        </label>
      )}
      {problem && (
        <p className="warn box" role="alert">
          {problem}
        </p>
      )}
      <button type="submit" className="button go big">
        Save
      </button>
    </form>
  );
}
