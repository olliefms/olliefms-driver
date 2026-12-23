import { useEffect, useState } from "react";

const HOUR = 60 * 60 * 1000;

/**
 * Offers a reload once the host has a newer version than this page. Each tab
 * reloads only when its own person says so, so nothing typed is lost.
 */
export function UpdateNotice() {
  const [offered, setOffered] = useState(false);
  useEffect(() => {
    let last = Date.now();
    const check = async () => {
      last = Date.now();
      const found = await fetch("/version.json", { cache: "no-store" })
        .then((res) => (res.ok ? res.json() : undefined))
        .catch(() => undefined);
      if (typeof found?.build === "string" && found.build !== __BUILD__) setOffered(true);
    };
    const back = () => {
      if (document.visibilityState === "visible" && Date.now() - last > HOUR / 12) check();
    };
    const timer = setInterval(check, HOUR);
    document.addEventListener("visibilitychange", back);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", back);
    };
  }, []);
  if (!offered) return null;
  return (
    <div className="banner floating" role="status">
      <span>New version available.</span>
      <button type="button" className="button go" onClick={() => location.reload()}>
        Reload
      </button>
      <button type="button" className="button" onClick={() => setOffered(false)}>
        Later
      </button>
    </div>
  );
}
