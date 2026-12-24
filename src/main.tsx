import "@fontsource-variable/figtree";
import "./styles.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app.js";
import { CALLBACK_PATH, createSession, startsSignIn } from "./auth/session.js";
import { kept as keptCompany } from "./company.js";
import { HostUnreachable, loadConfig } from "./config.js";
import { watchInstall } from "./install.js";
import { readKept, soon } from "./kept.js";
import { Legal } from "./pages/Legal.js";
import { Opening, unsentOf, Waits } from "./pages/SignInNow.js";
import { plain } from "./problem.js";
import { applyTheme, loadTheme, setCompanyColors } from "./theme/apply.js";
import { BUILTIN } from "./theme/builtin.js";
import { colorsOf } from "./theme/company.js";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Kept while at the sign-in page: it was reached by a link to /sign-in. */
const STRAIGHT = "olliefms-driver.straight";

function storageWorks(): boolean {
  try {
    localStorage.setItem("olliefms-driver.probe", "1");
    localStorage.removeItem("olliefms-driver.probe");
    return !!sessionStorage;
  } catch {
    return false;
  }
}

async function start() {
  const root = createRoot(document.getElementById("root") as HTMLElement);
  try {
    if (!storageWorks())
      throw new Error("This browser blocks storage for this site. Allow it, then try again.");
    const config = await loadConfig();
    const { theme, problem: themeProblem } = await loadTheme(config.theme);
    applyTheme(theme);
    const session = createSession(config);
    // Before anything that waits, so that the app doesn't open in other colors first.
    const known = session.signedIn() ? session.lastMe() : undefined;
    setCompanyColors(theme, known ? colorsOf(known.brand) : (keptCompany(config.server)?.colors ?? null));

    // The code in the address works once, so it is used before anything can render twice.
    let signInProblem: string | undefined;
    let justSignedIn = false;
    let straight = false;
    if (location.pathname === CALLBACK_PATH) {
      let next = "/";
      try {
        next = await session.finishSignIn();
        justSignedIn = true;
        straight = sessionStorage.getItem(STRAIGHT) !== null;
      } catch (e) {
        if (!session.signedIn()) signInProblem = plain(e);
      }
      sessionStorage.removeItem(STRAIGHT);
      history.replaceState(null, "", next);
    }
    if (startsSignIn(location.pathname)) {
      // Gone from the address first, so that going back or a reload doesn't start it again.
      history.replaceState(null, "", "/");
      const last = session.signedIn() ? session.lastMe() : undefined;
      const stay = () => location.reload(); // which also stops a sign-in on its way
      const unsent = last ? await unsentOf(last.id) : 0;
      if (last && unsent)
        await new Promise<void>((go) =>
          root.render(<Waits me={last} unsent={unsent} stay={stay} go={() => go()} />),
        );
      root.render(<Opening stay={last && stay} />);
      // The Back button can bring this page back as it was left.
      const back = (e: PageTransitionEvent) => e.persisted && location.reload();
      addEventListener("pageshow", back);
      try {
        // Whoever is signed in here stays so until the new sign-in works.
        sessionStorage.setItem(STRAIGHT, "1");
        return await session.signIn("/");
      } catch (e) {
        sessionStorage.removeItem(STRAIGHT);
        removeEventListener("pageshow", back);
        if (!session.signedIn()) signInProblem = `The sign-in page could not be opened. ${plain(e, "")}`;
      }
    }
    const reading = session.signedIn() ? readKept(session.signInId()) : Promise.resolve([]);
    const kept = await Promise.race([reading, soon()]);
    root.render(
      <StrictMode>
        <App
          kept={kept ?? []}
          {...(kept ? {} : { late: reading })}
          app={{ config, theme, session, justSignedIn, straight, ...(themeProblem ? { themeProblem } : {}) }}
          {...(signInProblem ? { signInProblem } : {})}
        />
      </StrictMode>,
    );
  } catch (e) {
    applyTheme(BUILTIN);
    const passing = e instanceof HostUnreachable;
    root.render(
      <main className="notice">
        <h1>{passing ? "The app can't open" : "The app isn't set up yet"}</h1>
        <p>{message(e)}</p>
        <p>{passing ? "Try again in a moment." : "See the self-hosting guide for configuration."}</p>
        <button type="button" className="button go" onClick={() => location.reload()}>
          Try again
        </button>
        <Legal />
      </main>,
    );
  }
}

watchInstall();
start();
// Asks the browser not to throw the app's data away when the phone runs low: it holds what is not sent yet.
void navigator.storage?.persist?.().catch(() => {});
if (import.meta.env.PROD) navigator.serviceWorker?.register("/sw.js").catch(() => {});
