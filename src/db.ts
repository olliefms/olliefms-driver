// The browser's own database: the copy of what was read ("kept"), what waits to be sent ("outbox"), and the
// photos that go with it ("pages"), and the pages of the permit book ("book").

export type Store = "kept" | "outbox" | "pages" | "book";

/** Does one thing with a store, or with two at once. Gives undefined where the browser has no database, or it is full. */
export async function store<T>(
  names: Store | [Store, Store],
  mode: IDBTransactionMode,
  act: (rows: IDBObjectStore, others: IDBObjectStore) => IDBRequest<T>,
): Promise<{ result: T } | undefined> {
  if (!globalThis.indexedDB) return undefined;
  try {
    return await new Promise((resolve, reject) => {
      const opening = indexedDB.open("olliefms-driver", 3);
      opening.onupgradeneeded = ({ oldVersion }) => {
        if (oldVersion < 1) {
          opening.result.createObjectStore("kept");
          opening.result.createObjectStore("outbox", { keyPath: "id" });
        }
        if (oldVersion < 2) opening.result.createObjectStore("pages");
        opening.result.createObjectStore("book");
      };
      opening.onerror = () => reject(opening.error);
      opening.onsuccess = () => {
        const db = opening.result;
        try {
          // What the driver entered is on the disk before it counts as written, not only on its way there.
          const durability = [names].flat().includes("outbox") ? "strict" : "default";
          const doing = db.transaction(names, mode, { durability });
          const [first, other] = [names].flat() as [Store, Store?];
          const asked = act(doing.objectStore(first), doing.objectStore(other ?? first));
          doing.oncomplete = () => {
            db.close();
            resolve({ result: asked.result });
          };
          doing.onabort = () => {
            db.close();
            reject(doing.error);
          };
        } catch (e) {
          db.close();
          reject(e);
        }
      };
    });
  } catch {
    return undefined;
  }
}
