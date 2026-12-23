import { useEffect, useState } from "react";
import type { Pages } from "../outbox.js";
import { shrink, typeOf } from "./photo.js";

const MOST = 50;
const LARGEST = 25;
/** What the server would turn down, said before anything is sent. The size is what it takes unless set otherwise. */
export function tooMuch(pages: Pages): string | undefined {
  if (pages.length > MOST) return `One paper can have ${MOST} pages.`;
  const size = pages.reduce((sum, { byteLength }) => sum + byteLength, 0);
  return size > LARGEST * 1024 * 1024 ? `These pages are over ${LARGEST} MB together.` : undefined;
}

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
  /** Given how to change them, because a photo can be ready after the page has moved on. */
  change: (how: (pages: Pages) => Pages) => void;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  /** They go with something else, and may be left out. */
  extra?: boolean;
}) {
  const { pages, change, busy, setBusy, extra = false } = props;
  const [lost, setLost] = useState(0);
  const take = async (input: HTMLInputElement) => {
    const files = [...(input.files ?? [])];
    // Or the same photo chosen again would change nothing.
    input.value = "";
    if (!files.length) return;
    setBusy(true);
    let failed = 0;
    // One by one: a phone hasn't the memory for several photos at full size.
    for (const file of files) {
      try {
        const page = await shrink(file);
        change((was) => [...was, page]);
      } catch {
        failed += 1;
      }
    }
    setLost(failed);
    setBusy(false);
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
              drop={() => change((was) => was.filter((one) => one !== data))}
            />
          ))}
        </ol>
      )}
      <div className={first && !extra ? "" : "two"}>
        <label className={first && !extra ? "button go big" : "button"}>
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
      {lost > 0 && (
        <p className="warn box" role="alert">
          {lost === 1 ? "A photo" : `${lost} photos`} couldn't be read. Add {lost === 1 ? "it" : "them"}{" "}
          again.
        </p>
      )}
      {tooMuch(pages) && (
        <p className="warn box" role="alert">
          {tooMuch(pages)}
        </p>
      )}
    </section>
  );
}
