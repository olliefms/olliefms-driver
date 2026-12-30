import type { OllieClient, Result } from "@olliefms/sdk";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import type { Me } from "../auth/session.js";
import { useClosed } from "../closed.js";
import { useApp, useOnline } from "../context.js";
import { store } from "../db.js";
import type { Stop } from "../trips/model.js";
import { useBook, useEquipment } from "./queries.js";

type Papers = Result<"me.permitBook">["items"][number]["documents"];
type Address = NonNullable<Stop["facility"]>["address"];
/** The carrier under whose authority the truck runs. */
export interface Lease {
  number: string | null;
  startsOn: string;
  endsOn: string | null;
  carrier: {
    id: string;
    name: string;
    legalName: string | null;
    mcNumber: string | null;
    dotNumber: string | null;
    address: Address | null;
    phone: string | null;
  };
  documents: Papers;
}
/** A server from before leases, and a book kept from one, say nothing of them. */
export type Book = Result<"me.permitBook"> & { lease?: Lease | null };
interface Page {
  data: ArrayBuffer;
  type: string;
}
const keyOf = (document: string, page: number) => `${document}/${page}`;

async function fetchPage(client: OllieClient, document: string, page: number): Promise<Page> {
  const blob = await (await client.me.permitBookPage(document, page)).blob();
  return { data: await blob.arrayBuffer(), type: blob.type };
}

/** One page: from the phone, or from the server where the phone doesn't have it yet. */
export async function readPage(client: OllieClient, document: string, page: number): Promise<Blob> {
  const kept = await store<Page | undefined>("book", "readonly", (rows) => rows.get(keyOf(document, page)));
  const { data, type } = kept?.result ?? (await fetchPage(client, document, page));
  return new Blob([data], { type });
}

/**
 * Makes the phone hold the pages of this book and no others. A page never changes, so each is fetched once.
 * It stops when `on` says so, and leaves nothing behind once `same` says that somebody signed out.
 */
export async function keepPages(client: OllieClient, book: Book, on: () => boolean, same: () => boolean) {
  const still = () => on() && same();
  const wanted = new Map(
    [...book.items, ...(book.lease ? [book.lease] : [])].flatMap(({ documents }) =>
      documents.flatMap(({ id, pages }) =>
        Array.from({ length: pages }, (_, i) => [keyOf(id, i + 1), [id, i + 1]] as const),
      ),
    ),
  );
  const found = await store("book", "readonly", (rows) => rows.getAllKeys());
  if (!found || !still()) return;
  const have = new Set(found.result as string[]);
  for (const key of have) if (!wanted.has(key)) await store("book", "readwrite", (rows) => rows.delete(key));
  for (const [key, [document, number]] of wanted) {
    if (have.has(key)) continue;
    // One page that can't be read keeps none of the others off the phone. It is tried again with the next look.
    const page = await fetchPage(client, document, number).catch(() => undefined);
    if (!still()) return;
    if (page) await store("book", "readwrite", (rows) => rows.put(page, key));
    // Written after a sign-out had cleared the rest.
    if (!same()) await store("book", "readwrite", (rows) => rows.delete(key));
    if (!still()) return;
  }
}

/** Keeps the permit book on the phone for as long as the same sign-in lasts. */
export function useKeptBook(me: Me) {
  const { session } = useApp();
  const closed = useClosed();
  const online = useOnline() && !closed;
  const { data, dataUpdatedAt } = useBook(me);
  const queries = useQueryClient();
  const { data: now } = useEquipment(me);
  // Put in another truck, the driver needs that one's book at once.
  const other = !!data && !!now && (now.truck?.id ?? null) !== (data.truck?.id ?? null);
  useEffect(() => {
    if (other && online) void queries.invalidateQueries({ queryKey: ["truck", "book"] });
  }, [other, online, queries]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: each look at the book tries again what is missing
  useEffect(() => {
    if (!data || !online) return;
    const mine = session.signInId();
    let on = true;
    void keepPages(
      session.clientNow(),
      data,
      () => on,
      () => !!mine && session.signInId() === mine,
    );
    return () => {
      on = false;
    };
  }, [data, dataUpdatedAt, online, session]);
}
