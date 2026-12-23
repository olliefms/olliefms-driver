import "@fontsource-variable/figtree";
import "./styles.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app.js";
import { CALLBACK_PATH, createSession } from "./auth/session.js";
import { HostUnreachable, loadConfig } from "./config.js";
import { watchInstall } from "./install.js";
import { readKept, soon } from "./kept.js";
import { Legal } from "./pages/Legal.js";
import { plain } from "./problem.js";
import { applyTheme, loadTheme } from "./theme/apply.js";
import { BUILTIN } from "./theme/builtin.js";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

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

    // The code in the address works once, so it is used before anything can render twice.
    let signInProblem: string | undefined;
    let justSignedIn = false;
    if (location.pathname === CALLBACK_PATH) {
      let next = "/";
      try {
        next = await session.finishSignIn();
        justSignedIn = true;
      } catch (e) {
        if (!session.signedIn()) signInProblem = plain(e);
      }
      history.replaceState(null, "", next);
    }
    const reading = session.signedIn() ? readKept(session.signInId()) : Promise.resolve([]);
    const kept = await Promise.race([reading, soon()]);
    root.render(
      <StrictMode>
        <App
          kept={kept ?? []}
          {...(kept ? {} : { late: reading })}
          app={{ config, theme, session, justSignedIn, ...(themeProblem ? { themeProblem } : {}) }}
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
