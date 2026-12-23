import { useState } from "react";
import { useNavigate, useParams } from "react-router";
import { useNow, useTitle } from "../context.js";
import { outbox } from "../outbox.js";
import { Back } from "../shell/Shell.js";
import { type Item, newsOf } from "./news.js";
import { useNews, useTrip } from "./queries.js";

/** What the office changed, the old beside the new. */
export function Changed() {
  const { trip: id = "" } = useParams();
  const { news: all, known, error } = useNews();
  const { trip } = useTrip(id);
  const now = useNow();
  const latest = all.find((one) => one.id === id);
  // As first shown: "Got it" is said to that, and a change made while the driver reads asks again after it.
  const [shown, setShown] = useState<Item>();
  if (latest && shown?.tripId !== id) setShown(latest.item);
  const news = shown?.tripId === id ? newsOf(shown, trip, now) : latest;
  const go = useNavigate();
  useTitle("What changed");
  if (!news)
    return (
      <>
        <Back to={`/trips/${id}`} />
        <h1>{known ? "No new changes" : error ? "Can't load the changes" : "Loading…"}</h1>
        {!known && error && <p className="card">{error.message}</p>}
      </>
    );
  return (
    <>
      <Back to="/" />
      <h1>
        Trip {news.number} {news.over ?? "changed"}
      </h1>
      {news.over === "taken back" && <p className="card">Wait for dispatch before you go.</p>}
      {news.changes.length > 0 && (
        <section className="card changes" aria-label="Changes">
          {news.changes.map((change) => (
            <div key={change.id}>
              <b className={change.what === "Added" ? "good" : "warn"}>{change.what}</b>
              {change.title && <p>{change.title}</p>}
              {change.was && (
                <p className="dim">
                  <span className="hidden">Was </span>
                  <s>{change.was}</s>
                </p>
              )}
              {change.now && (
                <p className="notes">
                  {change.was && <span className="hidden">Now </span>}
                  {change.now}
                </p>
              )}
            </div>
          ))}
        </section>
      )}
      <button
        type="button"
        className="button go big"
        onClick={() => {
          void outbox.add({
            trip: news.id,
            tripNumber: news.number,
            stop: "",
            stopName: "",
            timezone: "",
            what: { kind: "got", version: news.version },
          });
          go("/");
        }}
      >
        Got it
      </button>
    </>
  );
}
