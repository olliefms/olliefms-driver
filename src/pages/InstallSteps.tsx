import { install, phone, useInstallState } from "../install.js";
import { Icon } from "../ui/Icon.js";

/** How to put the app on this phone's Home Screen: a button where the browser has one, else the steps. */
export function InstallSteps() {
  const state = useInstallState();
  if (state === "installed" || state === "none") return null;
  if (state === "done") return <p>Installed. Open it from your Home Screen.</p>;
  if (state === "offered")
    return (
      <button type="button" className="button go big" onClick={() => void install()}>
        Install
      </button>
    );
  if (phone() === "iphone")
    return (
      <ol className="steps">
        <li>
          Tap Share <Icon name="share" size={20} />. If you don't see it, tap ••• first.
        </li>
        <li>Tap Add to Home Screen, then Add.</li>
        <li>Open the app from your Home Screen.</li>
      </ol>
    );
  return (
    <ol className="steps">
      <li>Open your browser's menu.</li>
      <li>Tap Install app, or Add to Home screen.</li>
      <li>Open the app from your Home screen.</li>
    </ol>
  );
}
