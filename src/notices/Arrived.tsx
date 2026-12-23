import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router";
import { useMe } from "../context.js";
import { arrived, pageOfNotice } from "./model.js";
import { closeShown, noted, setNoted } from "./push.js";
import { useAlerts, useMarkRead } from "./queries.js";

/** Alerts that came since the driver last dealt with one here, over the menu of every page. */
export function Arrived() {
  const me = useMe();
  const { data } = useAlerts();
  const mark = useMarkRead();
  const { pathname } = useLocation();
  const listed = pathname === "/alerts";
  const [upTo, setUpTo] = useState(() => noted(me.id));
  const newest = data?.[0]?.id ?? 0;
  const deal = () => {
    setNoted(me.id, newest);
    setUpTo(newest);
  };
  // What was there before this phone's first look isn't news. Neither is what the list on screen shows.
  const known = !!data && (upTo === undefined || (listed && newest > upTo));
  // biome-ignore lint/correctness/useExhaustiveDependencies: `deal` is made anew each time
  useEffect(() => {
    if (known) deal();
  }, [known, newest]);

  const fresh = known ? [] : arrived(data, upTo);
  const [first] = fresh;
  // Gone to some other way, such as the banner over the trip: those are read too. One that comes later isn't.
  const came = useRef({ pathname, at: Date.now() });
  if (came.current.pathname !== pathname) came.current = { pathname, at: Date.now() };
  // biome-ignore lint/correctness/useExhaustiveDependencies: `fresh` is made anew each time
  useEffect(() => {
    for (const one of fresh) {
      const page = pageOfNotice(one);
      const there = !!page && (pathname === page || pathname === `${page}/changes`);
      if (there && Date.parse(one.createdAt) <= came.current.at) mark.mutate({ id: one.id });
    }
  }, [pathname, data]);

  // Felt as well as seen, but not for what was there when the app was opened.
  const felt = useRef<number>(undefined);
  useEffect(() => {
    if (!data) return;
    const before = felt.current;
    felt.current = Math.max(newest, before ?? 0);
    if (before !== undefined && first && first.id > before && document.visibilityState === "visible")
      navigator.vibrate?.([200, 100, 200]);
  }, [data, newest, first]);

  // It can come up right under a thumb that was going for something else.
  const [ready, setReady] = useState<number>();
  const id = first?.id;
  useEffect(() => {
    const timer = setTimeout(() => setReady(id), 700);
    return () => clearTimeout(timer);
  }, [id]);

  const one = fresh.length === 1 ? first : undefined;
  return (
    <div className={`said arrived${ready === id ? "" : " resting"}`} role="status">
      {first && (
        <>
          <Link
            to={(one && pageOfNotice(one)) ?? "/alerts"}
            onClick={() => {
              deal();
              if (one) mark.mutate({ id: one.id });
            }}
          >
            {one ? one.title : `${fresh.length} new alerts`}
            <small>{one ? one.body : first.title}</small>
          </Link>
          <button
            type="button"
            onClick={() => {
              deal();
              void closeShown((shown) => shown <= newest);
            }}
          >
            Close
          </button>
        </>
      )}
    </div>
  );
}
