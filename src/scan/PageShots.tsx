import { useEffect, useRef, useState } from "react";
import type { Pages } from "../outbox.js";
import { shrink, typeOf } from "./photo.js";

function Shot({ data, number, drop }: { data: ArrayBuffer; number: number; drop: () => void }) {
  const [url, setUrl] = useState<string>();
  const type = typeOf(data);
  useEffect(() => {
    const made = URL.createObjectURL(new Blob([data], { type }));
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [data, type]);
  return (
    <li>
      {type.startsWith("image/") ? <img src={url} alt={`Page ${number}`} /> : <span>Page {number}</span>}
      <button type="button" className="button" aria-label={`Remove page ${number}`} onClick={drop}>
        Remove
      </button>
    </li>
  );
}

/**
 * Takes the photos of one paper, a page at a time. While it is busy a photo is still being made ready, and
 * sending would leave it out.
 */
export function PageShots(props: {
  pages: Pages;
  change: (next: Pages) => void;
  busy: boolean;
  setBusy: (busy: boolean) => void;
}) {
  const { pages, change, busy, setBusy } = props;
  const now = useRef(pages);
  now.current = pages;
  const take = async (input: HTMLInputElement) => {
    const files = [...(input.files ?? [])];
    // Or the same photo chosen again would change nothing.
    input.value = "";
    if (!files.length) return;
    setBusy(true);
    try {
      // One by one: a phone hasn't the memory for several photos at full size.
      for (const file of files) change([...now.current, await shrink(file)]);
    } finally {
      setBusy(false);
    }
  };
  const first = pages.length === 0;
  return (
    <section className="shots" aria-label="Pages" aria-busy={busy}>
      {!first && (
        <ol>
          {pages.map((data, i) => (
            <Shot
              // biome-ignore lint/suspicious/noArrayIndexKey: a page has no name but its place
              key={`${i} ${data.byteLength}`}
              data={data}
              number={i + 1}
              drop={() => change(pages.filter((one) => one !== data))}
            />
          ))}
        </ol>
      )}
      <div className={first ? "" : "two"}>
        <label className={first ? "button go big" : "button"}>
          {busy ? "Adding…" : first ? "Take photo" : "Add page"}
          <input
            type="file"
            accept="image/*"
            capture="environment"
            disabled={busy}
            onChange={(e) => void take(e.target)}
          />
        </label>
        <label className="button">
          Choose from phone
          <input
            type="file"
            accept="image/*,application/pdf"
            multiple
            disabled={busy}
            onChange={(e) => void take(e.target)}
          />
        </label>
      </div>
    </section>
  );
}
