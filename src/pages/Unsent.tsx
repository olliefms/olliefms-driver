import { useEntries, useOnline, useTitle } from "../context.js";
import { type Entry, outbox } from "../outbox.js";
import { Back } from "../shell/Shell.js";
import { when } from "../time.js";
import { money } from "../ui/money.js";

const DELAY = {
  traffic: "traffic",
  weather: "weather",
  breakdown: "breakdown",
  shipper_receiver: "shipper or receiver",
  driver: "driver",
  hours_of_service: "hours",
  other: "other",
};

export function entryWords({ what, timezone, undone }: Entry): string {
  if (what.kind === "paper")
    return what.receipt ? `${what.label}, ${money(what.receipt.amount)}` : what.label;
  if (what.kind === "delay") return `Delayed, ${DELAY[what.reason]}`;
  const name = what.field === "actualArrival" ? "Arrived" : "Departed";
  if (undone && what.to) return `Undo: ${name.toLowerCase()} ${when(what.to, timezone)}`;
  return what.to ? `${name} ${when(what.to, timezone)}` : `${name}: cleared`;
}

/** What the driver entered that the server doesn't have. */
export function Unsent() {
  useTitle("Not sent yet");
  const entries = useEntries();
  const online = useOnline();
  return (
    <>
      <Back to="/" />
      <h1>Not sent yet</h1>
      {outbox.loose() && (
        <p className="warn box">
          This phone has no room to keep these. Leave the app open until they are sent.
        </p>
      )}
      {entries.length === 0 ? (
        <p className="card">Everything is sent.</p>
      ) : (
        <section className="card list" aria-label="Entries">
          {entries.map((entry) => (
            <div key={entry.id} className="entry">
              <b>{entryWords(entry)}</b>
              <small>{entry.stop ? `${entry.stopName}, trip ${entry.tripNumber}` : when(entry.at)}</small>
              {entry.problem ? (
                <>
                  <p className="warn box">{entry.problem}</p>
                  <div className="two">
                    <button type="button" className="button" onClick={() => void outbox.retry(entry.id)}>
                      Send again
                    </button>
                    <button type="button" className="button" onClick={() => void outbox.takeBack(entry.id)}>
                      Discard
                    </button>
                  </div>
                </>
              ) : (
                <small>{online ? "Sending" : "Sends when you have signal"}</small>
              )}
            </div>
          ))}
        </section>
      )}
      {online && entries.some(({ problem }) => !problem) && (
        <button type="button" className="button" onClick={() => void outbox.flush()}>
          Send now
        </button>
      )}
    </>
  );
}
