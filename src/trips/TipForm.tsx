import { useState } from "react";
import { useNavigate, useParams } from "react-router";
import { useMe, useTitle } from "../context.js";
import { can, whyNot } from "../may.js";
import type { TipAnswer, TipTopic } from "../outbox.js";
import { Back, Plain } from "../shell/Shell.js";
import { useUnsaved } from "../ui/unsaved.js";
import { useTrip } from "./queries.js";
import { leaveTip } from "./record.js";
import { ANSWER, ANSWERS, mayTell, TOPIC } from "./tips.js";

const TOPICS = Object.entries(TOPIC) as [TipTopic, string][];

export function TipForm() {
  const { trip: id = "", stop: stopId } = useParams();
  const { trip, error } = useTrip(id);
  const me = useMe();
  const go = useNavigate();
  const [topic, setTopic] = useState<TipTopic>();
  const [answer, setAnswer] = useState<TipAnswer | null>(null);
  const [text, setText] = useState("");
  useTitle("Tip for other drivers");
  useUnsaved(!!topic || !!text);
  const stop = trip?.stops?.find((one) => one.id === stopId);
  if (!trip) return error ? <Plain title="Can't open this stop">{<p>{error.message}</p>}</Plain> : null;
  if (!stop || !can(me, "trips.leaveTip") || !mayTell(trip, stop))
    return <Plain title={whyNot(me, "trips.leaveTip", "Tips can't be added to this stop")} />;
  const answers = topic && ANSWERS[topic];
  const at = `/trips/${trip.id}/stops/${stop.id}`;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const words = text.trim();
        if (!topic || !(answer || words)) return;
        void leaveTip(trip, stop, { topic, answer, text: words || null });
        go(at);
      }}
    >
      <Back to={at} />
      <div>
        <small>{stop.name}</small>
        <h1>Tip for other drivers</h1>
      </div>
      <fieldset className="chips three">
        <legend>About</legend>
        {TOPICS.map(([value, label]) => (
          <label key={value}>
            <input
              type="radio"
              name="topic"
              required
              checked={topic === value}
              onChange={() => {
                setTopic(value);
                setAnswer(null);
              }}
            />
            <span>{label}</span>
          </label>
        ))}
      </fieldset>
      {answers && (
        <fieldset className="chips three">
          <legend>{TOPIC[topic]}</legend>
          {answers.map((value) => (
            <label key={value}>
              <input
                type="radio"
                name="answer"
                required={!text.trim()}
                checked={answer === value}
                onChange={() => setAnswer(value)}
              />
              <span>{ANSWER[value]}</span>
            </label>
          ))}
        </fieldset>
      )}
      {topic && (
        <label className="field">
          {answers ? "Details" : TOPIC[topic]}
          <textarea
            rows={3}
            value={text}
            maxLength={1000}
            required={!answer}
            onChange={(e) => setText(e.target.value.trimStart())}
          />
        </label>
      )}
      <button type="submit" className="button go big">
        Send
      </button>
    </form>
  );
}
