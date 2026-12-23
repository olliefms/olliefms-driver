// The browser's own database: the copy of what was read ("kept"), what waits to be sent ("outbox"), and the
// photos that go with it ("pages").

export type Store = "kept" | "outbox" | "pages";

/** Does one thing with a store, or with two at once. Gives undefined where the browser has no database, or it is full. */
export async function store<T>(
  names: Store | [Store, Store],
  mode: IDBTransactionMode,
  act: (rows: IDBObjectStore, others: IDBObjectStore) => IDBRequest<T>,
): Promise<{ result: T } | undefined> {
  if (!globalThis.indexedDB) return undefined;
  try {
    return await new Promise((resolve, reject) => {
      const opening = indexedDB.open("olliefms-driver", 2);
      opening.onupgradeneeded = ({ oldVersion }) => {
        if (oldVersion < 1) {
          opening.result.createObjectStore("kept");
          opening.result.createObjectStore("outbox", { keyPath: "id" });
        }
        opening.result.createObjectStore("pages");
      };
      opening.onerror = () => reject(opening.error);
      opening.onsuccess = () => {
        const db = opening.result;
        try {
          const doing = db.transaction(names, mode);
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
