import { OllieApiError, type OllieClient } from "@olliefms/sdk";
import type { Entry, Outcome, Pages, What } from "../outbox.js";
import { notesWithout, type PhotosOf, type Report, type Submission, wordsOf } from "./model.js";

type OfInspection = Extract<What, { kind: "inspection" | "review" | "defectPhotos" }>;
export const isOfInspection = (what: What): what is OfInspection =>
  what.kind === "inspection" || what.kind === "review" || what.kind === "defectPhotos";

/** The defect the server made of the one at that place on the report. */
function defectOf(saved: Report, sent: Submission, { unit, at }: PhotosOf): string | undefined {
  const there = saved.units.find(({ unitId }) => unitId === unit)?.defects ?? [];
  const sheet = sent.truckId === unit ? sent.truck : sent.trailers?.find((one) => one.trailerId === unit);
  const defects = sheet?.defects ?? [];
  // In the order they were sent, unless the server found two of them to be the same.
  if (there.length === defects.length) return there[at]?.defectId;
  return there.find(({ itemKey }) => itemKey && itemKey === defects[at]?.itemKey)?.defectId;
}

export async function sendOfInspection(
  client: OllieClient,
  entry: Entry,
  what: OfInspection,
  pages: () => Promise<Pages | undefined>,
  /** Whether these photos got there although no answer came back. */
  there: (defect: string) => Promise<boolean>,
): Promise<Outcome> {
  const { key: idempotencyKey } = entry;
  if (what.kind === "review") {
    const { inspection, signedName, reviewedAt, readAt } = what;
    try {
      await client.me.reviewInspection(inspection, { signedName, reviewedAt, readAt }, { idempotencyKey });
    } catch (e) {
      if (e instanceof OllieApiError && e.status === 404)
        return { refused: "This report is no longer about your truck or trailer." };
      throw e;
    }
    return "done";
  }
  if (what.kind === "defectPhotos") {
    const [first, ...rest] = what.photos;
    if (!first) return "done";
    const data = (await pages())?.slice(first.from, first.from + first.count);
    if (!data?.length) return { refused: "The photos are no longer on this phone." };
    if (!(await there(first.defect)))
      await client.documents.create(
        { metadata: { type: "photo", links: [{ kind: "defect", id: first.defect }] }, pages: data },
        { idempotencyKey },
      );
    return rest.length ? { next: { ...what, photos: rest } } : "done";
  }
  const { report, units, photos } = what;
  let saved: Report;
  try {
    // The server knows the report by its submissionId, however late it comes again.
    saved = await client.me.submitInspection(report, { idempotencyKey });
  } catch (e) {
    const at =
      e instanceof OllieApiError && e.code === "link-unavailable"
        ? e.fields.flatMap(({ path }) => /^trailers\.(\d+)\.trailerId$/.exec(path)?.[1] ?? [])[0]
        : undefined;
    const trailer = at === undefined ? undefined : report.trailers?.[Number(at)]?.trailerId;
    if (!trailer) throw e;
    return {
      refused: `Trailer ${units[trailer] ?? ""} wasn't hooked to your truck. Tell dispatch what you found on it.`,
      without: trailer,
    };
  }
  const shown = photos.flatMap((one) => {
    const defect = defectOf(saved, report, one);
    return defect ? [{ defect, from: one.from, count: one.count }] : [];
  });
  return shown.length ? { next: { kind: "defectPhotos", words: what.words, photos: shown } } : "done";
}

/** The same report without one trailer. Undefined where nothing would be left of it. */
export function withoutTrailer(
  what: Extract<What, { kind: "inspection" }>,
  trailer: string,
): typeof what | undefined {
  const { trailers = [], notes = "", ...report } = what.report;
  const left = trailers.filter(({ trailerId }) => trailerId !== trailer);
  if (!report.truck && !left.length) return undefined;
  const number = (id: string) => what.units[id] ?? "";
  const said = notesWithout(notes, number(trailer));
  return {
    ...what,
    words: wordsOf(report.kind, [
      ...(report.truck ? [{ kind: "truck" as const, unitNumber: number(report.truckId) }] : []),
      ...left.map(({ trailerId }) => ({ kind: "trailer" as const, unitNumber: number(trailerId) })),
    ]),
    report: { ...report, ...(said ? { notes: said } : {}), ...(left.length ? { trailers: left } : {}) },
    photos: what.photos.filter(({ unit }) => unit !== trailer),
  };
}
