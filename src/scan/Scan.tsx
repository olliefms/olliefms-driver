import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import { useMe, useTitle } from "../context.js";
import { can } from "../may.js";
import { type Entry, outbox, type Pages, type Receipt } from "../outbox.js";
import { saySending } from "../shell/said.js";
import { dayOf } from "../time.js";
import { kindOf } from "../trips/model.js";
import { useTrip, useTrips } from "../trips/queries.js";
import { amountOf, gallonsOf } from "../ui/money.js";
import { useUnsaved } from "../ui/unsaved.js";
import { handOver, readDraft, setDraft, useDraft } from "./draft.js";
import {
  CATEGORIES,
  hasStop,
  isReceipt,
  KINDS,
  type Kind,
  kindOfPaper,
  likely,
  likelyKind,
  paperOf,
  placeFor,
  places,
} from "./kinds.js";
import { PageShots, tooMuch } from "./PageShots.js";

/** Photo first. Then what it is and where it's from, already filled in as well as can be guessed. */
export function Scan() {
  useTitle("Scan");
  const me = useMe();
  const pages = useDraft(me.id);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void readDraft(me.id);
  }, [me.id]);
  const change = (how: (pages: Pages) => Pages) => void setDraft(me.id, how);
  return (
    <>
      <h1>Scan</h1>
      {pages && <PageShots pages={pages} change={change} busy={busy} setBusy={setBusy} />}
      {!!pages?.length && (
        <Form pages={pages} busy={busy} sent={(id) => void handOver(me.id, outbox.safe(id))} />
      )}
    </>
  );
}

export const amountProblem = (typed: string): string | undefined =>
  amountOf(typed) === undefined ? "Enter the amount, such as 145.00." : undefined;

/** An entry that was turned down, back in the form to be put right. */
const useBefore = (): Entry | undefined => (useLocation().state as { entry?: Entry } | null)?.entry;

function Form({ pages, busy, sent }: { pages: Pages; busy: boolean; sent: (id: string) => void }) {
  const me = useMe();
  const go = useNavigate();
  const [asked] = useSearchParams();
  const before = useBefore();
  const paper = before?.what.kind === "paper" ? before.what : undefined;
  const old = paper?.receipt;
  const { current, last } = useTrips();
  // Opened from a stop's page, which may be of an older trip.
  const from = useTrip((asked.get("trip") ?? before?.trip) || (current?.id ?? last?.id ?? "")).trip;
  const known = places(current, last);
  const all =
    from && !known.some(({ trip }) => trip.id === from.id) ? [...places(from, undefined), ...known] : known;
  const named = all.find(({ stop }) => stop.id === (asked.get("stop") ?? before?.stop));
  const guess = named ?? likely(all);
  const [chosenKind, setKind] = useState<Kind | undefined>(() => paper && kindOfPaper(paper));
  const [chosenStop, setStop] = useState<string>();
  const [category, setCategory] = useState<Receipt["category"]>(
    old && old.category !== "fuel" && old.category !== "lumper" ? old.category : "scale",
  );
  const [amount, setAmount] = useState(old?.amount.toFixed(2) ?? "");
  const [paidBy, setPaidBy] = useState<Receipt["paidBy"] | undefined>(old?.paidBy);
  const [vendor, setVendor] = useState(old?.vendor ?? "");
  const [today] = useState(() => dayOf(Date.now()));
  const [day, setDay] = useState(() => (old && before ? (old.on ?? dayOf(before.at)) : today));
  const [gallons, setGallons] = useState(old?.gallons?.toString() ?? "");
  const [state, setState] = useState(old?.state ?? "");
  const [fuel, setFuel] = useState<NonNullable<Receipt["fuel"]>>(old?.fuel ?? "diesel");
  const [note, setNote] = useState(paper?.note ?? "");
  const [tried, setTried] = useState(false);
  const pressed = useRef(false);
  useUnsaved(true);
  const money = can(me, "expenses.create");
  // A paper that isn't a receipt has to be about a stop.
  const kinds = KINDS.filter(([value]) => (isReceipt(value) ? money : all.length > 0));
  const suggested = likelyKind(guess);
  // What was chosen may be gone from the list since: the company can switch receipts off meanwhile.
  const kind =
    [chosenKind, suggested].find((one) => kinds.some(([value]) => value === one)) ?? kinds[0]?.[0] ?? "photo";
  const receipt = isReceipt(kind);
  const place = hasStop(kind)
    ? (all.find(({ stop }) => stop.id === chosenStop) ?? (named ? guess : placeFor(kind, guess, all)))
    : undefined;
  const problem =
    tooMuch(pages) ??
    (receipt
      ? (amountProblem(amount) ??
        (kind === "fuel" && gallons && !gallonsOf(gallons)
          ? "Enter the gallons, such as 100.234."
          : undefined) ??
        (kind === "fuel" && state && state.length !== 2
          ? "Enter the state's two letters, such as TN."
          : undefined) ??
        (day > today ? "The date is in the future." : undefined) ??
        (paidBy ? undefined : "Choose who paid."))
      : undefined);
  if (!kinds.length) return <p className="card">You have no trip to file this under yet.</p>;
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        setTried(true);
        if (problem || pressed.current) return;
        pressed.current = true;
        const made = paperOf(kind, category);
        void outbox
          .add(
            {
              trip: place?.trip.id ?? "",
              tripNumber: place?.trip.tripNumber ?? "",
              stop: place?.stop.id ?? "",
              stopName: place?.stop.name ?? "",
              timezone: place?.stop.timezone ?? "",
              what: {
                kind: "paper",
                ...made,
                note: note.trim() || null,
                ...(receipt && paidBy
                  ? {
                      receipt: {
                        category: kind === "receipt" ? category : (kind as "lumper" | "fuel"),
                        amount: amountOf(amount) ?? 0,
                        paidBy,
                        vendor: vendor.trim() || null,
                        on: day === today ? null : day,
                        gallons: kind === "fuel" ? (gallonsOf(gallons) ?? null) : null,
                        fuel: kind === "fuel" ? fuel : null,
                        state: kind === "fuel" && state ? state : null,
                      },
                    }
                  : {}),
              },
            },
            pages,
          )
          .then(({ id }) => {
            sent(id);
            saySending(`Sending ${made.label}`);
            go(
              receipt ? "/pay?show=receipts" : place ? `/trips/${place.trip.id}/stops/${place.stop.id}` : "/",
            );
          });
      }}
    >
      <fieldset className="chips three">
        <legend>What is it?</legend>
        {kinds.map(([value, label]) => (
          <label key={value}>
            <input type="radio" name="kind" checked={kind === value} onChange={() => setKind(value)} />
            <span>{label}</span>
          </label>
        ))}
      </fieldset>
      {hasStop(kind) && all.length > 0 && (
        <label className="field">
          Stop
          <select value={place?.stop.id ?? ""} onChange={(e) => setStop(e.target.value)}>
            {all.map(({ trip, stop }) => (
              <option key={stop.id} value={stop.id}>
                {kindOf(stop)}, {stop.name} (trip {trip.tripNumber})
              </option>
            ))}
          </select>
        </label>
      )}
      {kind === "receipt" && (
        <label className="field">
          For
          <select value={category} onChange={(e) => setCategory(e.target.value as Receipt["category"])}>
            {CATEGORIES.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      )}
      {receipt && (
        <>
          <label className="field">
            Amount
            <input
              inputMode="decimal"
              autoComplete="off"
              placeholder="0.00"
              value={amount}
              aria-invalid={tried && !!problem}
              onChange={(e) => setAmount(e.target.value)}
            />
          </label>
          <fieldset className="chips two">
            <legend>Paid by</legend>
            {(
              [
                ["driver", "Me"],
                ["company", "Company"],
              ] as const
            ).map(([value, label]) => (
              <label key={value}>
                <input
                  type="radio"
                  name="payer"
                  checked={paidBy === value}
                  onChange={() => setPaidBy(value)}
                />
                <span>{label}</span>
              </label>
            ))}
          </fieldset>
          {kind === "fuel" && (
            <fieldset className="chips three">
              <legend>Fuel</legend>
              {(
                [
                  ["diesel", "Diesel"],
                  ["def", "DEF"],
                  ["reefer", "Reefer"],
                ] as const
              ).map(([value, label]) => (
                <label key={value}>
                  <input type="radio" name="fuel" checked={fuel === value} onChange={() => setFuel(value)} />
                  <span>{label}</span>
                </label>
              ))}
            </fieldset>
          )}
          {kind === "fuel" && (
            <div className="two">
              <label className="field">
                Gallons
                <input
                  inputMode="decimal"
                  autoComplete="off"
                  value={gallons}
                  onChange={(e) => setGallons(e.target.value)}
                />
              </label>
              <label className="field">
                State
                <input
                  maxLength={2}
                  autoCapitalize="characters"
                  autoComplete="off"
                  placeholder="TN"
                  value={state}
                  onChange={(e) => setState(e.target.value.toUpperCase().replace(/[^A-Z]/g, ""))}
                />
              </label>
            </div>
          )}
          <label className="field">
            Where
            <input value={vendor} maxLength={200} onChange={(e) => setVendor(e.target.value)} />
          </label>
          <label className="field">
            Date
            <input
              type="date"
              required
              value={day}
              max={today}
              onChange={(e) => setDay(e.target.value || today)}
            />
          </label>
        </>
      )}
      <label className="field">
        Note
        <input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
      </label>
      {tried && problem && (
        <p className="warn box" role="alert">
          {problem}
        </p>
      )}
      <button type="submit" className="button go big" disabled={busy}>
        Send
      </button>
    </form>
  );
}
