import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router";
import { useClosed } from "../closed.js";
import { useApp, useEntries, useMe, useOnline, useTitle } from "../context.js";
import { STATUS } from "../hours/model.js";
import { keepInspection, keptInspection, photosOf } from "../inspect/draft.js";
import { withoutTrailer } from "../inspect/send.js";
import { can } from "../may.js";
import { byItself, type Entry, outbox } from "../outbox.js";
import { readDraft, setDraft } from "../scan/draft.js";
import { withdraw } from "../scan/withdraw.js";
import { Back } from "../shell/Shell.js";
import { duration, when } from "../time.js";
import { answerOf, TOPIC } from "../trips/tips.js";
import { swapWords } from "../truck/record.js";
import { money } from "../ui/money.js";
import { Sure } from "../ui/Sure.js";

const DELAY = {
  traffic: "traffic",
  weather: "weather",
  breakdown: "breakdown",
  shipper_receiver: "shipper or receiver",
  driver: "driver",
  hours_of_service: "hours",
  other: "other",
};

export function entryWords({ what, tripNumber, timezone, undone }: Entry): string {
  if (what.kind === "paper")
    return what.receipt ? `${what.label}, ${money(what.receipt.amount)}` : what.label;
  if (what.kind === "delay") return `Delayed, ${DELAY[what.reason]}`;
  if (what.kind === "tip") return `Tip, ${TOPIC[what.topic]}: ${answerOf(what)}`;
  if (what.kind === "vote")
    return `${what.verdict === "confirm" ? "Still right" : "Out of date"}, ${what.words}`;
  if (what.kind === "hook") return `Hook ${what.unit}`;
  if (what.kind === "swap") return swapWords(what);
  if (what.kind === "drop") return `Drop ${what.unit}`;
  if (what.kind === "defect") return `Defect, ${what.unit}: ${what.description}`;
  if (what.kind === "seen") return `Seen: ${what.words}`;
  if (what.kind === "inspection") return what.words;
  if (what.kind === "defectPhotos") return `Photos, ${what.words}`;
  if (what.kind === "review") return `Read and signed: ${what.words}`;
  if (what.kind === "got") return `Got it, trip ${tripNumber}`;
  if (what.kind === "hours")
    return `${STATUS[what.hours.status]}, ${duration(what.hours.driveMinutes)} drive`;
  const name = what.field === "actualArrival" ? "Arrived" : "Departed";
  if (undone && what.to) return `Undo: ${name.toLowerCase()} ${when(what.to, timezone)}`;
  return what.to ? `${name} ${when(what.to, timezone)}` : `${name}: cleared`;
}

/** What the driver entered that the server doesn't have. */
export function Unsent() {
  useTitle("Not sent yet");
  const entries = useEntries();
  const closed = useClosed();
  const online = useOnline() && !closed;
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
            <Waiting key={entry.id} entry={entry} online={online} closed={!!closed} />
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

function Waiting({ entry, online, closed }: { entry: Entry; online: boolean; closed: boolean }) {
  const { client } = useApp().session;
  const me = useMe();
  const go = useNavigate();
  const queries = useQueryClient();
  const [stopped, setStopped] = useState<string>();
  const [busy, setBusy] = useState(false);
  const { id, what, problem } = entry;
  const paper = what.kind === "paper";
  const giveUp = async () => {
    setBusy(true);
    setStopped(await withdraw(client, entry, true));
    void queries.invalidateQueries({ queryKey: ["me"] });
    setBusy(false);
  };
  /** Its photos go back to where they were taken, and the form is filled in as it was. */
  const change = async () => {
    setBusy(true);
    const pages = await outbox.pages(id).catch(() => undefined);
    if ((await readDraft(me.id)).length) setStopped("Send or remove the photos under Scan first.");
    else if (!pages?.length) setStopped("The photos can't be read now.");
    else {
      await setDraft(me.id, () => pages);
      const why = await withdraw(client, entry);
      if (!why) return go("/scan", { state: { entry } });
      await setDraft(me.id, () => []);
      setStopped(why);
      void queries.invalidateQueries({ queryKey: ["me"] });
    }
    setBusy(false);
  };
  /** A signed report goes back to being filled in, photos and all, and is signed again. */
  const reopen = async () => {
    if (what.kind !== "inspection") return;
    setBusy(true);
    const { draft, photos } = what;
    const pages = photos.length ? await outbox.pages(id).catch(() => undefined) : [];
    if (keptInspection(me.id, outbox.entries())) setStopped("Finish the inspection you began first.");
    else if (!pages) setStopped("The photos can't be read now.");
    else {
      for (const { unit, item, from, count } of photos)
        await setDraft(photosOf(me.id, draft.started, unit, item), () => pages.slice(from, from + count));
      const why = await withdraw(client, entry);
      if (!why) {
        keepInspection(me.id, draft);
        return go("/truck/inspect");
      }
      setStopped(why);
    }
    setBusy(false);
  };
  return (
    <div className="entry">
      <b>{entryWords(entry)}</b>
      <small>{entry.stop ? `${entry.stopName}, trip ${entry.tripNumber}` : when(entry.at)}</small>
      {problem ? (
        <p className="warn box">{problem}</p>
      ) : (
        <small>
          {online
            ? "Sending"
            : closed
              ? "Sends when the account is open again"
              : "Sends when you have signal"}
        </small>
      )}
      {stopped && (
        <p className="warn box" role="alert">
          {stopped}
        </p>
      )}
      {(problem || byItself(what)) && (
        <div className="three">
          {problem && (
            <button type="button" className="button" disabled={busy} onClick={() => void outbox.retry(id)}>
              Send again
            </button>
          )}
          {entry.without && what.kind === "inspection" && withoutTrailer(what, entry.without) && (
            <button
              type="button"
              className="button"
              disabled={busy}
              onClick={() => void outbox.retry(id, true)}
            >
              Send without {what.units[entry.without]}
            </button>
          )}
          {problem && what.kind === "inspection" && can(me, "me.submitInspection") && (
            <button type="button" className="button" disabled={busy} onClick={() => void reopen()}>
              Change
            </button>
          )}
          {what.kind === "hook" && (
            <button type="button" className="button" onClick={() => go("/truck/hook", { state: { entry } })}>
              Change
            </button>
          )}
          {paper && !what.again && !what.defect && (!what.receipt || can(me, "expenses.create")) && (
            <button type="button" className="button" disabled={busy} onClick={() => void change()}>
              Change
            </button>
          )}
          <Sure ask="Discard" act="Discard" busy={busy} go={() => void giveUp()} />
        </div>
      )}
    </div>
  );
}
