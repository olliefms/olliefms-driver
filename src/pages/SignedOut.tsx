import { useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useEffect, useLayoutEffect, useState } from "react";
import { Link } from "react-router";
import type { Me } from "../auth/session.js";
import { useClosed } from "../closed.js";
import { NOBODY, useCompany } from "../company.js";
import { useApp, useOnline, useTitle } from "../context.js";
import { installed, phone, useInstallState } from "../install.js";
import { clearShown, dropLeft, dropPush } from "../notices/push.js";
import { outbox } from "../outbox.js";
import { plain } from "../problem.js";
import { setBanded } from "../theme/apply.js";
import { InstallSteps } from "./InstallSteps.js";

/** How long a page waits before it shows itself without the company. */
const PATIENCE = 2_000;

/** A page outside the menu: signed out, or stopped before the app could open. */
export function Notice({ title, children }: { title: string; children?: ReactNode }) {
  useTitle(title);
  const { theme } = useApp();
  useLayoutEffect(() => {
    setBanded(theme, true);
    return () => setBanded(theme, false);
  }, [theme]);
  const told = useCompany();
  const company = told === NOBODY ? null : told;
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setWaited(true), PATIENCE);
    return () => clearTimeout(timer);
  }, []);
  // Tried again when signal is back.
  const tried = `${company?.logo} ${useOnline()}`;
  const [failed, setFailed] = useState<string>();
  return (
    <main className="notice">
      <p className={told === undefined && !waited ? "brand unknown" : "brand"}>
        {company?.logo && tried !== failed ? (
          <img className="paper" src={company.logo} alt="" onError={() => setFailed(tried)} />
        ) : (
          !company && <img src={theme.brand.icon ?? "/icon.svg"} alt="" width="56" height="56" />
        )}
        <span>{company?.name ?? theme.brand.name}</span>
      </p>
      <h1>{title}</h1>
      {children}
      <Link to="/about">About</Link>
    </main>
  );
}

/** For whoever opened the wrong app. Not in the installed one, which somebody chose. */
function OfficeApp() {
  const { officeApp } = useApp().config;
  return officeApp && !installed() ? <a href={officeApp}>Office app</a> : null;
}

/**
 * First the app goes on the phone, then the driver signs in: on an iPhone a sign-in in the browser doesn't
 * reach the app on the Home Screen, and only that one gets alerts.
 */
export function SignedOut(props: { returnTo: string; ended: boolean; problem?: string | undefined }) {
  useEffect(() => void dropLeft(), []);
  const { session } = useApp();
  const state = useInstallState();
  const nobody = useCompany() === NOBODY;
  const suspended = useClosed() === "suspended";
  const queries = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string>();
  const problem = failed ?? props.problem;
  if (nobody)
    return (
      <Notice title="There is no company at this address.">
        {props.ended && <p role="status">You were signed out.</p>}
        <p>Check the spelling.</p>
        <button
          type="button"
          className="button"
          onClick={() => queries.invalidateQueries({ queryKey: ["company"] })}
        >
          Try again
        </button>
      </Notice>
    );
  const signIn = async () => {
    setBusy(true);
    setFailed(undefined);
    try {
      await session.signIn(props.returnTo);
    } catch (e) {
      setFailed(`The sign-in page could not be opened. ${plain(e, "")}`);
      setBusy(false);
    }
  };
  const first = state !== "installed" && state !== "none";
  const button = (
    <button type="button" className={first ? "button" : "button go big"} disabled={busy} onClick={signIn}>
      {busy ? "Opening…" : first ? "Sign in here instead" : "Sign in"}
    </button>
  );
  return (
    <Notice title={first ? "Put the app on your phone" : "Sign in"}>
      {props.ended && !problem && <p role="status">You were signed out. Sign in again.</p>}
      {suspended && !problem && <p className="warn box">Your company's account is suspended.</p>}
      {problem && (
        <p className="warn box" role="alert">
          {problem}
        </p>
      )}
      {first && (
        <>
          <InstallSteps />
          {phone() === "iphone" && <p className="dim">Alerts work only from the Home Screen.</p>}
        </>
      )}
      {button}
      <OfficeApp />
    </Notice>
  );
}

export function NotADriver({ me }: { me: Me }) {
  const { session } = useApp();
  const [waiting, setWaiting] = useState(0);
  useEffect(() => {
    void outbox.count(me.id).then(setWaiting);
    // Whoever drove with this phone before gets no alerts on it now.
    void dropPush();
    void clearShown();
  }, [me.id]);
  return (
    <Notice title="This app is for drivers">
      <p>
        {me.displayName} isn't linked to a driver. Ask your office to link your account, then sign in again.
      </p>
      {waiting > 0 && (
        <p className="warn box">
          {waiting} {waiting === 1 ? "entry isn't" : "entries aren't"} sent yet. Signing out deletes{" "}
          {waiting === 1 ? "it" : "them"}.
        </p>
      )}
      <button
        type="button"
        className="button"
        onClick={() => session.signOut().catch(() => session.forget())}
      >
        Sign out
      </button>
      <OfficeApp />
    </Notice>
  );
}
