import type { Body, Result } from "@olliefms/sdk";
import type { Entry } from "../outbox.js";
import { HOUR } from "../time.js";
import type { Truck } from "../truck/model.js";

export type Form = Result<"me.inspectionForm">;
export type Report = Result<"me.getInspection">;
export type Kind = Report["kind"];
export type Submission = Body<"me.submitInspection"> & { inspectedAt: string };
type Item = Form["items"]["truck"][number];
type NewSheet = NonNullable<Submission["truck"]>;
type SentDefect = NonNullable<NewSheet["defects"]>[number];

export const KIND: Record<Kind, string> = { pre_trip: "Pre-trip", post_trip: "Post-trip" };

/** A truck or trailer to go through, as it was when the driver began. */
export interface Unit {
  kind: "truck" | "trailer";
  id: string;
  unitNumber: string;
  items: Pick<Item, "key" | "label" | "category" | "required">[];
  /** Reported before and not repaired yet. */
  known: { id: string; category: string; description: string; unsafe: boolean }[];
}
export type Answered = NewSheet["items"][number]["result"];
export interface Answer {
  result: Answered;
  /** The defect is this one, reported before. */
  same?: string;
  words?: string;
  safe?: boolean;
  /** Marked by the app, from what the driver said of that defect. */
  byItself?: true;
}
export interface Sheet {
  /** Not on this report. */
  off?: boolean;
  items: Record<string, Answer>;
  known: Record<string, { there?: boolean; safe?: boolean }>;
}
/** An inspection under way. The list and the words to sign stay what they were when it began. */
export interface Draft {
  started: number;
  kind: Kind;
  truck: { id: string; unitNumber: string };
  units: Unit[];
  statements: Form["statements"];
  sheets: Record<string, Sheet>;
  odometer: string;
  notes: string;
}
/** Photos of one defect: whose, where it stands among that unit's defects, and which of the entry's pages. */
export interface PhotosOf {
  unit: string;
  item: string;
  at: number;
  from: number;
  count: number;
}

export const nameOf = ({ kind, unitNumber }: Pick<Unit, "kind" | "unitNumber">): string =>
  `${kind === "truck" ? "Truck" : "Trailer"} ${unitNumber}`;

const knownOn = (form: Form, unit: string): Unit["known"] =>
  (form.units.find(({ id }) => id === unit)?.openDefects ?? []).map(
    ({ id, category, description, unsafe }) => ({ id, category, description, unsafe }),
  );

export function begin(form: Form, equipment: Truck, kind: Kind, now = Date.now()): Draft | undefined {
  const { truck, trailers } = equipment;
  if (!truck) return undefined;
  const unit = (kind: Unit["kind"], id: string, unitNumber: string): Unit => ({
    kind,
    id,
    unitNumber,
    items: form.items[kind].map(({ key, label, category, required }) => ({ key, label, category, required })),
    known: knownOn(form, id),
  });
  const units = [
    unit("truck", truck.id, truck.unitNumber),
    // One the server doesn't have yet can't be named to it.
    ...trailers.flatMap(({ id, unitNumber }) => (id ? [unit("trailer", id, unitNumber)] : [])),
  ];
  return {
    started: now,
    kind,
    truck: { id: truck.id, unitNumber: truck.unitNumber },
    units,
    statements: form.statements,
    sheets: Object.fromEntries(units.map(({ id }) => [id, { items: {}, known: {} }])),
    odometer: "",
    notes: "",
  };
}

/** Whether the driver now has another truck, or other trailers, than when they began. */
export const isOther = (draft: Draft, { truck, trailers }: Truck): boolean =>
  draft.truck.id !== truck?.id ||
  draft.units
    .filter(({ kind }) => kind === "trailer")
    .map(({ id }) => id)
    .sort()
    .join() !==
    trailers
      .flatMap(({ id }) => id ?? [])
      .sort()
      .join();

/** The items found to be this defect, reported before. */
const partsOf = (sheet: Sheet, id: string): string[] =>
  Object.entries(sheet.items).flatMap(([key, { result, same }]) =>
    result === "defect" && same === id ? [key] : [],
  );
/** What the driver said of a defect reported before, on its own row or by naming it under an item. */
export const isThere = (sheet: Sheet, id: string): boolean | undefined =>
  partsOf(sheet, id).length ? true : sheet.known[id]?.there;

/**
 * Every item not answered yet is OK. "Anything else" is no item to look at, and where a defect is still there the
 * driver has to say which part it is.
 */
export function restOk({ items, known }: Unit, sheet: Sheet): Sheet {
  const open = new Set(
    known
      .filter(({ id }) => isThere(sheet, id) && !partsOf(sheet, id).length)
      .map(({ category }) => category),
  );
  const rest = items.filter(
    ({ key, category }) => key !== "other" && !open.has(category) && !sheet.items[key],
  );
  return {
    ...sheet,
    items: { ...sheet.items, ...Object.fromEntries(rest.map(({ key }) => [key, { result: "ok" }])) },
  };
}

/** Says whether a defect reported before is still there, and marks its part where that can only be one. */
export function stillThere({ items, known }: Unit, sheet: Sheet, id: string, there: boolean): Sheet {
  const answers = { ...sheet.items };
  if (there) {
    const parts = items.filter(({ category }) => category === known.find((one) => one.id === id)?.category);
    const [only] = parts;
    if (parts.length === 1 && only && !answers[only.key] && !partsOf(sheet, id).length)
      answers[only.key] = { result: "defect", same: id, byItself: true };
  } else
    for (const key of partsOf(sheet, id)) {
      const { byItself, same: _, ...said } = answers[key] as Answer;
      if (byItself) delete answers[key];
      else answers[key] = said;
    }
  return { ...sheet, items: answers, known: { ...sheet.known, [id]: { ...sheet.known[id], there } } };
}

/** The driver's own answer for an item. */
export function answered(sheet: Sheet, item: string, part: Partial<Answer>): Sheet {
  const { byItself: _, ...was } = sheet.items[item] ?? { result: "defect" as const };
  const said: Answer = { ...was, ...part };
  if (said.result !== "defect") delete said.same;
  return { ...sheet, items: { ...sheet.items, [item]: said } };
}

/** Defects reported on these units that the driver hasn't been shown. */
export const newlyKnown = (draft: Draft, form: Form): { unit: Unit; known: Unit["known"] }[] =>
  draft.units.flatMap((unit) => {
    const known = knownOn(form, unit.id).filter(({ id }) => !unit.known.some((one) => one.id === id));
    return known.length ? [{ unit, known }] : [];
  });

export const MOST_NOTES = 1_000;
/** Never through the middle of a character, which the server would refuse. */
const cut = (words: string, most: number) => words.slice(0, most).replace(/[\uD800-\uDBFF]$/, "");
const GONE = "Not there any more. ";
export const wordsOf = (kind: Kind, units: Pick<Unit, "kind" | "unitNumber">[]): string =>
  `${KIND[kind]}, ${units.map(nameOf).join(", ")}`;
/** The notes without what they say of one trailer. */
export const notesWithout = (notes: string, unitNumber: string): string =>
  notes
    .split("\n")
    .filter((line) => !line.startsWith(`${GONE}Trailer ${unitNumber}: `))
    .join("\n");

/**
 * What is sent. `pages` holds the photos by unit and item. A defect that is gone is named in the notes: only the
 * office can close it, and this is how they hear of it.
 */
export function toReport(
  draft: Draft,
  signedName: string,
  pages: (unit: string, item: string) => ArrayBuffer[],
  now = Date.now(),
): { report: Submission; photos: PhotosOf[]; pages: ArrayBuffer[] } {
  const all: ArrayBuffer[] = [];
  const photos: PhotosOf[] = [];
  const gone: string[] = [];
  const sheetOf = (unit: Unit): NewSheet => {
    const sheet = draft.sheets[unit.id] ?? { items: {}, known: {} };
    const defects: SentDefect[] = [];
    const items: NewSheet["items"] = [];
    const worse = (id: string) => (sheet.known[id]?.safe === false ? { unsafe: true } : {});
    for (const { key } of unit.items) {
      const answer = sheet.items[key];
      if (!answer) continue;
      items.push({ key, result: answer.result });
      if (answer.result !== "defect") continue;
      const own = pages(unit.id, key);
      if (own.length) {
        photos.push({ unit: unit.id, item: key, at: defects.length, from: all.length, count: own.length });
        all.push(...own);
      }
      const words = answer.words?.trim();
      defects.push(
        answer.same
          ? { defectId: answer.same, itemKey: key, ...worse(answer.same) }
          : { itemKey: key, description: words ?? "", unsafe: answer.safe === false },
      );
    }
    for (const { id, description } of unit.known) {
      const there = isThere(sheet, id);
      if (there === false) gone.push(cut(`${GONE}${nameOf(unit)}: ${description.replace(/\s+/g, " ")}`, 160));
      if (there && !defects.some((one) => "defectId" in one && one.defectId === id))
        defects.push({ defectId: id, ...worse(id) });
    }
    return { items, ...(defects.length ? { defects } : {}) };
  };
  const units = draft.units.filter(({ id }) => !draft.sheets[id]?.off);
  const truck = units.find(({ kind }) => kind === "truck");
  const trailers = units.filter(({ kind }) => kind === "trailer");
  const sheets = {
    ...(truck ? { truck: sheetOf(truck) } : {}),
    ...(trailers.length ? { trailers: trailers.map((one) => ({ trailerId: one.id, ...sheetOf(one) })) } : {}),
  };
  const notes = cut([draft.notes.trim(), ...gone].filter(Boolean).join("\n"), 2_000);
  return {
    report: {
      submissionId: crypto.randomUUID(),
      kind: draft.kind,
      truckId: draft.truck.id,
      startedAt: new Date(draft.started).toISOString(),
      inspectedAt: new Date(now).toISOString(),
      ...(truck && draft.odometer ? { odometer: Number(draft.odometer) } : {}),
      ...(notes ? { notes } : {}),
      signedName: signedName.trim(),
      ...sheets,
    },
    photos,
    pages: all,
  };
}

/** Whether this driver wrote or signed it, and no repair has been certified since: they know what it says. */
function isKnown({ signature, units }: Report, driver: string | null, theirs: Set<string>): boolean {
  return units
    .filter(({ unitId, awaitsReview }) => awaitsReview && theirs.has(unitId))
    .every(({ defects, reviews }) => {
      const last = reviews.filter(({ driverId }) => driverId === driver).at(-1);
      const knew = last?.at ?? (signature.driverId === driver ? signature.at : undefined);
      return (
        !!knew &&
        defects.every(
          ({ defectId, certification }) =>
            !certification ||
            // They may have signed after a repair that their phone hadn't heard of.
            (!last?.uncertifiedDefectIds.includes(defectId) &&
              Date.parse(certification.at) <= Date.parse(knew)),
        )
      );
    });
}

/**
 * The reports still to read and sign before driving. The server asks for a signature until every defect is
 * certified; here a driver isn't asked for the same words twice.
 */
export function toSign(form: Form | undefined, driver: string | null, entries: Entry[]): Report[] {
  const signed = new Set(entries.map(({ what }) => what.kind === "review" && what.inspection));
  const theirs = new Set(form?.units.map(({ id }) => id));
  return (form?.toReview ?? []).filter((one) => !signed.has(one.id) && !isKnown(one, driver, theirs));
}

const SHIFT = 16 * HOUR;
/** By when in a shift the one after driving is asked for. */
const LATE = 8 * HOUR;

/**
 * The report the company wants now, if any. It goes by what this driver signed last on this truck, not by the
 * date, since a shift can cross midnight.
 */
export function asked(
  form: Form | undefined,
  signed: Pick<Report, "kind" | "truckId" | "inspectedAt">[],
  truck: string,
  now: number,
): Kind | undefined {
  const last = (kind: Kind) =>
    Math.max(
      0,
      ...signed
        .filter((one) => one.kind === kind && one.truckId === truck)
        .map((o) => Date.parse(o.inspectedAt)),
    );
  const [pre, post] = [last("pre_trip"), last("post_trip")];
  const { preTrip, postTrip } = form?.ask ?? {};
  if (preTrip) {
    const working = pre > post && now - pre < SHIFT;
    if (!working) return now - post < LATE ? undefined : "pre_trip";
    return postTrip && now - pre > LATE ? "post_trip" : undefined;
  }
  return postTrip && now - post > SHIFT ? "post_trip" : undefined;
}

export const CONDITION: Record<Report["units"][number]["condition"], string> = {
  satisfactory: "No defects",
  defects: "Defects",
  unsafe: "Not safe to drive",
};
