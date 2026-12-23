import { useEffect, useRef, useState } from "react";

/** A button that asks before it does what can't be undone. The one that does it can't be hit by a double tap. */
export function Sure(props: { ask: string; keep?: string; act: string; busy?: boolean; go: () => void }) {
  const { ask, keep = "Keep", act, busy = false, go } = props;
  const [asks, setAsks] = useState(false);
  const [ready, setReady] = useState(false);
  const stay = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!asks) return;
    stay.current?.focus();
    const timer = setTimeout(() => setReady(true), 1_000);
    return () => {
      clearTimeout(timer);
      setReady(false);
    };
  }, [asks]);
  if (!asks)
    return (
      <button type="button" className="button" onClick={() => setAsks(true)}>
        {ask}
      </button>
    );
  return (
    <div className="two">
      <button ref={stay} type="button" className="button" onClick={() => setAsks(false)}>
        {keep}
      </button>
      <button type="button" className="button" disabled={busy || !ready} onClick={go}>
        {act}
      </button>
    </div>
  );
}
