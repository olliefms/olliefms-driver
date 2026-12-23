// The browser's own database: the copy of what was read ("kept"), and what waits to be sent ("outbox").

export type Store = "kept" | "outbox";

/** Does one thing with a store. Gives undefined where the browser has no database, or it is full. */
export async function store<T>(
  name: Store,
  mode: IDBTransactionMode,
  act: (rows: IDBObjectStore) => IDBRequest<T>,
): Promise<{ result: T } | undefined> {
  if (!globalThis.indexedDB) return undefined;
  try {
    return await new Promise((resolve, reject) => {
      const opening = indexedDB.open("olliefms-driver", 1);
      opening.onupgradeneeded = () => {
        opening.result.createObjectStore("kept");
        opening.result.createObjectStore("outbox", { keyPath: "id" });
      };
      opening.onerror = () => reject(opening.error);
      opening.onsuccess = () => {
        const db = opening.result;
        const doing = db.transaction(name, mode);
        const asked = act(doing.objectStore(name));
        doing.oncomplete = () => {
          db.close();
          resolve({ result: asked.result });
        };
        doing.onabort = () => {
          db.close();
          reject(doing.error);
        };
      };
    });
  } catch {
    return undefined;
  }
}
