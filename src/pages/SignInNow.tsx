import { useEffect, useState } from "react";
import type { Me } from "../auth/session.js";
import { keptInspection } from "../inspect/draft.js";
import { outbox } from "../outbox.js";
import { readDraft } from "../scan/draft.js";

// What a link to /sign-in shows before the app itself opens.

/** How much of this person's is only on this phone, as signing out counts it. */
export async function unsentOf(me: string): Promise<number> {
  const [entries, photos] = await Promise.all([
    outbox.count(me).catch(() => 0),
    readDraft(me).catch(() => []),
  ]);
  return entries + (photos.length ? 1 : 0) + (keptInspection(me, []) ? 1 : 0);
}

/** Another driver would see "All sent" where this one's entries wait, so it is said first. */
export function Waits({ me, unsent, stay, go }: { me: Me; unsent: number; stay(): void; go(): void }) {
  const name = me.displayName;
  return (
    <main className="notice">
      <h1>{name} is signed in here</h1>
      <p className="warn box">
        {unsent} {unsent === 1 ? "entry isn't" : "entries aren't"} sent yet.{" "}
        {unsent === 1 ? "It stays" : "They stay"} on this phone until {name} signs in again.
      </p>
      <button type="button" className="button go big" onClick={stay}>
        Go on as {name}
      </button>
      <button type="button" className="button" onClick={go}>
        Sign in again
      </button>
    </main>
  );
}

/** Whoever is signed in needn't wait for a slow server: `stay` opens the app as it was. */
export function Opening({ stay }: { stay: (() => void) | undefined }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 3_000);
    return () => clearTimeout(timer);
  }, []);
  return (
    <main className="notice">
      <h1>Opening…</h1>
      {slow && stay && (
        <button type="button" className="button" onClick={stay}>
          Go back to the app
        </button>
      )}
    </main>
  );
}
