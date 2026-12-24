import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type RefObject, useRef, useState } from "react";
import { Link } from "react-router";
import { useApp, useEntries, useMe, useNow } from "../context.js";
import { can, hasFeature } from "../may.js";
import { plain } from "../problem.js";
import { say } from "../shell/said.js";
import { ago } from "../time.js";
import { Icon } from "../ui/Icon.js";
import { Sure } from "../ui/Sure.js";
import type { Stop, Trip } from "./model.js";
import { useTips } from "./queries.js";
import { voteOnTip } from "./record.js";
import { answerOf, mayTell, type Tip, TOPIC } from "./tips.js";

const VERDICTS = [
  ["confirm", "Still right"],
  ["outdated", "Out of date"],
] as const;

function OneTip(props: { tip: Tip; trip: Trip; stop: Stop; heading: RefObject<HTMLHeadingElement | null> }) {
  const { tip, trip, stop, heading } = props;
  const { client } = useApp().session;
  const me = useMe();
  const now = useNow();
  const queries = useQueryClient();
  const [open, setOpen] = useState(false);
  const entry = useEntries().findLast(({ what }) => what.kind === "vote" && what.tip === tip.id);
  const said = entry?.what.kind === "vote" ? entry.what.verdict : tip.myVote;
  const withdraw = useMutation({
    networkMode: "always",
    mutationFn: () =>
      client.facilityTips.update(tip.id, { hidden: true, hiddenReason: "Withdrawn by its driver" }),
    onSuccess: () => {
      say("Tip removed");
      // The button pressed goes with the tip.
      heading.current?.focus({ preventScroll: true });
      return queries.invalidateQueries({ queryKey: ["tips"] });
    },
  });
  const words = `${TOPIC[tip.topic]}: ${answerOf(tip)}`;
  const own = tip.mine && tip.canChange;
  const mayVote = !own && can(me, "trips.voteOnTip") && mayTell(trip, stop, now);
  const says = (
    <span>
      <b>{TOPIC[tip.topic]}:</b> {answerOf(tip)}
      <small>
        {tip.status === "outdated"
          ? "May be out of date"
          : `${tip.status === "disputed" ? "Some drivers disagree. " : ""}Confirmed ${ago(tip.lastConfirmedAt, now)}`}
      </small>
    </span>
  );
  return (
    <div className={tip.topic === "hazard" ? "tip warn box" : "tip"}>
      {own || mayVote || tip.photoIds.length > 0 || tip.place ? (
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
          {says}
          <Icon name={open ? "less" : "open"} size={20} />
        </button>
      ) : (
        says
      )}
      {open && (
        <>
          {(tip.photoIds.length > 0 || tip.place) && (
            <div className="two">
              {tip.photoIds.map((id, i) => (
                <Link key={id} className="button" to={`/papers/${id}`}>
                  Photo{tip.photoIds.length > 1 && ` ${i + 1}`}
                </Link>
              ))}
              {tip.place && (
                <a
                  className="button"
                  href={`https://www.google.com/maps/search/?api=1&query=${tip.place.lat},${tip.place.lng}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  Map
                </a>
              )}
            </div>
          )}
          {mayVote && (
            <div className="two">
              {VERDICTS.map(([verdict, label]) => (
                <button
                  key={verdict}
                  type="button"
                  className={said === verdict ? "button go" : "button"}
                  aria-pressed={said === verdict}
                  onClick={() => {
                    if (said !== verdict) void voteOnTip(trip, stop, { tip: tip.id, verdict, words });
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
          {withdraw.error && (
            <p className="warn box" role="alert">
              {plain(withdraw.error)}
            </p>
          )}
          {own && <Sure ask="Remove" act="Remove" busy={withdraw.isPending} go={() => withdraw.mutate()} />}
        </>
      )}
    </div>
  );
}

/** What drivers told each other about the place, and the way to add to it. */
export function Tips({ trip, stop }: { trip: Trip; stop: Stop }) {
  const me = useMe();
  const now = useNow();
  const heading = useRef<HTMLHeadingElement>(null);
  const tips = useTips(trip)?.find(({ stopIds }) => stopIds.includes(stop.id))?.tips ?? [];
  const waiting = useEntries().filter((entry) => entry.stop === stop.id && entry.what.kind === "tip");
  const may = can(me, "trips.leaveTip") && mayTell(trip, stop, now);
  if (!hasFeature(me, "driver_tips") || (!may && !tips.length && !waiting.length)) return null;
  return (
    <section className="card list" aria-labelledby="tips">
      <h2 id="tips" ref={heading} tabIndex={-1}>
        Driver tips
      </h2>
      {tips.map((tip) => (
        <OneTip key={tip.id} tip={tip} trip={trip} stop={stop} heading={heading} />
      ))}
      {waiting.map(({ id, what, problem }) => (
        <Link key={id} className="row" to="/unsent">
          <span>
            {what.kind === "tip" && (
              <>
                <b>{TOPIC[what.topic]}:</b> {answerOf(what)}
              </>
            )}
          </span>
          <span className="warn">{problem ? "Not accepted" : "Waiting to send"}</span>
        </Link>
      ))}
      {may && (
        <Link className="row sets" to={`/trips/${trip.id}/stops/${stop.id}/tip`}>
          <b>Tip for other drivers</b>
          <span>Add</span>
        </Link>
      )}
    </section>
  );
}
