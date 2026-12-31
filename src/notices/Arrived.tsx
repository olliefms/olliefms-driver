import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router";
import { useMe } from "../context.js";
import { arrived, linkOf } from "./model.js";
import { closeShown, NOTED_KEY, noted, setNoted } from "./push.js";
import { useAlerts, useMarkRead } from "./queries.js";

/** Alerts that came since the driver last dealt with one here, over the menu of every page. */
export function Arrived() {
  const me = useMe();
  const { data, isFetchedAfterMount } = useAlerts();
  const mark = useMarkRead();
  const { pathname, search } = useLocation();
  const where = pathname + search;
  const listed = pathname === "/alerts";
  const [upTo, setUpTo] = useState(() => noted(me.id));
  const newest = data?.[0]?.id ?? 0;
  const deal = () => {
    setNoted(me.id, newest);
    setUpTo(noted(me.id));
  };
  // Dealt with in another window.
  useEffect(() => {
    const heard = ({ key }: StorageEvent) => key === NOTED_KEY && setUpTo((was) => noted(me.id) ?? was);
    addEventListener("storage", heard);
    return () => removeEventListener("storage", heard);
  }, [me.id]);
  // What was there before this phone's first look isn't news. Neither is what the list on screen shows.
  const known = !!data && (upTo === undefined || (listed && newest > upTo));
  // biome-ignore lint/correctness/useExhaustiveDependencies: `deal` is made anew each time
  useEffect(() => {
    if (known) deal();
  }, [known, newest]);

  // Pressed: it stays a moment, inert, so that a second tap doesn't land on what is under it.
  const [pressed, setPressed] = useState(false);
  const press = (then: () => void) => {
    if (pressed) return;
    setPressed(true);
    setTimeout(() => {
      deal();
      then();
      setPressed(false);
    }, 500);
  };

  const fresh = known ? [] : arrived(data, upTo);
  const [first] = fresh;
  // Gone to some other way, such as the banner over the trip: those are read too, each tried once. By id and not
  // by time, since the phone's clock may be wrong. One that comes later isn't.
  const came = useRef({ where, upTo: 0 });
  const tried = useRef(new Set<number>());
  // biome-ignore lint/correctness/useExhaustiveDependencies: `fresh` is made anew each time
  useEffect(() => {
    if (came.current.where !== where) came.current = { where, upTo: newest };
    if (pressed) return;
    for (const one of fresh) {
      const page = linkOf(me, one);
      const there = !!page && (where === page || pathname === page || pathname === `${page}/changes`);
      if (!there || one.id > came.current.upTo || tried.current.has(one.id)) continue;
      tried.current.add(one.id);
      mark.mutate({ id: one.id });
    }
  }, [where, data, pressed]);

  // Felt as well as seen, but not for what was there when the app was opened.
  const felt = useRef<number>(undefined);
  useEffect(() => {
    if (!isFetchedAfterMount) return;
    const before = felt.current;
    felt.current = Math.max(newest, before ?? 0);
    if (before !== undefined && first && first.id > before && document.visibilityState === "visible")
      navigator.vibrate?.([200, 100, 200]);
  }, [isFetchedAfterMount, newest, first]);

  // It can come up right under a thumb that was going for something else.
  const [ready, setReady] = useState<number>();
  const id = first?.id;
  useEffect(() => {
    const timer = setTimeout(() => setReady(id), 700);
    return () => clearTimeout(timer);
  }, [id]);

  const one = fresh.length === 1 ? first : undefined;
  return (
    <div className={`said arrived${ready === id && !pressed ? "" : " resting"}`} role="status">
      {first && (
        <>
          <Link
            to={(one && linkOf(me, one)) ?? "/alerts"}
            onClick={() => press(() => one && mark.mutate({ id: one.id }))}
          >
            {one ? one.title : `${fresh.length} new alerts`}
            <small>{one ? one.body : first.title}</small>
          </Link>
          <button type="button" onClick={() => press(() => void closeShown((shown) => shown <= newest))}>
            Close
          </button>
        </>
      )}
    </div>
  );
}
