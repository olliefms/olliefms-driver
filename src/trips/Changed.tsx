import { useNavigate, useParams } from "react-router";
import { useTitle } from "../context.js";
import { Back } from "../shell/Shell.js";
import { gotIt, useNews, useTrip } from "./queries.js";

/** What the office changed, the old beside the new. */
export function Changed() {
  const { trip: id = "" } = useParams();
  const news = useNews().find((one) => one.id === id);
  const { trip } = useTrip(id);
  const go = useNavigate();
  useTitle("What changed");
  if (!news)
    return (
      <>
        <Back to={`/trips/${id}`} />
        <h1>No new changes</h1>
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
            <div key={`${change.what} ${change.title} ${change.now}`}>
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
          gotIt(news, trip);
          go("/");
        }}
      >
        Got it
      </button>
    </>
  );
}
