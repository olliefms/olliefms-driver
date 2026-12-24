import { useEffect, useState } from "react";
import { Link } from "react-router";
import { useClosed } from "../closed.js";
import { useApp, useEntries, useMe, useTitle } from "../context.js";
import { keptInspection } from "../inspect/draft.js";
import { useInstallState } from "../install.js";
import { can } from "../may.js";
import { PhoneAlerts } from "../notices/PhoneAlerts.js";
import { readDraft, useDraft } from "../scan/draft.js";
import { type Appearance, appearance, setAppearance } from "../theme/apply.js";
import { InstallSteps } from "./InstallSteps.js";

const LOOKS: [Appearance, string][] = [
  ["system", "Auto"],
  ["light", "Day"],
  ["dark", "Night"],
];

export function More() {
  const { theme } = useApp();
  const me = useMe();
  const entries = useEntries();
  const install = useInstallState();
  const [look, setLook] = useState(appearance);
  useTitle("More");
  return (
    <>
      <h1>{me.displayName}</h1>
      <section className="card list" aria-label="Pages">
        {can(me, "me.equipment") && (
          <Link className="row" to="/truck">
            <b>Truck and permit book</b>
          </Link>
        )}
        {can(me, "hos.available") && (
          <Link className="row" to="/hours">
            <b>Hours</b>
          </Link>
        )}
        {can(me, "drivers.getOwn") && (
          <Link className="row" to="/license">
            <b>License and medical card</b>
          </Link>
        )}
        <Link className="row" to="/trips/past">
          <b>Past trips</b>
        </Link>
        {entries.length > 0 && (
          <Link className="row" to="/unsent">
            <b>Not sent yet</b>
            <span className="warn">{entries.length}</span>
          </Link>
        )}
        <Link className="row" to="/about">
          <b>About</b>
        </Link>
      </section>
      <PhoneAlerts />
      {install !== "installed" && install !== "none" && (
        <section className="card">
          <b>Put the app on your phone</b>
          <InstallSteps />
        </section>
      )}
      {theme.colors.light && theme.colors.dark && (
        <fieldset className="chips three">
          <legend>Colors</legend>
          {LOOKS.map(([value, label]) => (
            <label key={value}>
              <input
                type="radio"
                name="look"
                checked={look === value}
                onChange={() => {
                  setLook(value);
                  setAppearance(theme, value);
                }}
              />
              <span>{label}</span>
            </label>
          ))}
        </fieldset>
      )}
      <SignOut />
    </>
  );
}

function SignOut() {
  const { session } = useApp();
  const holder = useMe();
  const me = holder.id;
  const draft = useDraft(me);
  useEffect(() => {
    void readDraft(me);
  }, [me]);
  // Photos taken and not sent are one more, and so is an inspection begun.
  const entries = useEntries();
  // Not one that can't be signed any more: there is nothing to go back for.
  const begun = can(holder, "me.submitInspection") && keptInspection(me, entries);
  const waiting = entries.length + (draft?.length ? 1 : 0) + (begun ? 1 : 0);
  const [asks, setAsks] = useState(false);
  const [busy, setBusy] = useState(false);
  const [unreached, setUnreached] = useState(false);
  const suspended = useClosed() === "suspended";
  const leave = async () => {
    setBusy(true);
    try {
      await session.signOut();
    } catch {
      setUnreached(true);
      setBusy(false);
    }
  };
  if (asks && waiting > 0 && !unreached)
    return (
      <section className="card">
        <p className="warn box" role="alert">
          {waiting} {waiting === 1 ? "entry isn't" : "entries aren't"} sent yet. Signing out deletes{" "}
          {waiting === 1 ? "it" : "them"}.
        </p>
        <div className="two">
          <button type="button" className="button" onClick={() => setAsks(false)}>
            Stay signed in
          </button>
          <button type="button" className="button" disabled={busy} onClick={leave}>
            Sign out anyway
          </button>
        </div>
      </section>
    );
  return (
    <>
      {unreached && (
        <p className="warn box" role="alert">
          {suspended ? "Your company's account is suspended" : "Can't reach the server"}, so you're still
          signed in. Signing out on this phone only leaves the sign-in open on the server.
        </p>
      )}
      <button
        type="button"
        className="button"
        disabled={busy}
        onClick={() => {
          setUnreached(false);
          if (waiting > 0) setAsks(true);
          else void leave();
        }}
      >
        {busy ? "Signing out…" : "Sign out"}
      </button>
      {unreached && (
        <button type="button" className="button" onClick={() => session.forget()}>
          Sign out on this phone only
        </button>
      )}
    </>
  );
}
