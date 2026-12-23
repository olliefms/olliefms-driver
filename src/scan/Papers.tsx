import { can } from "@olliefms/sdk";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { useApp, useEntries, useMe, useNow } from "../context.js";
import { when } from "../time.js";
import type { Stop, Trip } from "../trips/model.js";
import { nameOf } from "./kinds.js";

/** The papers of a stop: what the server has, and what is still on the phone. */
export function Papers({ trip, stop }: { trip: Trip; stop: Stop }) {
  const { client } = useApp().session;
  const me = useMe();
  const now = useNow();
  const waiting = useEntries().filter((entry) => entry.stop === stop.id && entry.what.kind === "paper");
  const { data = [] } = useQuery({
    queryKey: ["papers", "stop", stop.id],
    enabled: can(me, "documents.list"),
    queryFn: async () => (await client.documents.list({ tripStopId: stop.id, limit: 100 })).items,
  });
  const may = can(me, "documents.create") && trip.status !== "cancelled";
  if (!may && !data.length && !waiting.length) return null;
  return (
    <section className="card list" aria-label="Papers">
      {data.map(({ id, type, pages, createdAt }) => (
        <Link key={id} className="row" to={`/papers/${id}`}>
          <span>
            <b>{nameOf(type)}</b>
            {pages.length > 1 && <small>{pages.length} pages</small>}
          </span>
          <span>{when(createdAt, undefined, now)}</span>
        </Link>
      ))}
      {waiting.map(({ id, what, problem }) => (
        <Link key={id} className="row" to="/unsent">
          <b>{what.kind === "paper" && what.label}</b>
          <span className="warn">{problem ? "Not accepted" : "Waiting to send"}</span>
        </Link>
      ))}
      {may && (
        <Link className="row sets" to={`/scan?trip=${trip.id}&stop=${stop.id}`}>
          <b>Papers</b>
          <span>Scan</span>
        </Link>
      )}
    </section>
  );
}
