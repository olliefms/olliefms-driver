import type { Result } from "@olliefms/sdk";
import type { Tone } from "../trips/model.js";
import { money } from "../ui/money.js";

export type Expense = Result<"expenses.get"> & {
  /** Paid back outside a statement. An older server doesn't say. */
  reimbursement?: {
    paidOn: string;
    method: keyof typeof METHOD;
    reference: string | null;
    amount: number;
  } | null;
};
export type Settlement = Result<"settlements.get">;

const CATEGORY: Record<Expense["category"], string> = {
  fuel: "Fuel",
  toll: "Toll",
  scale: "Scale",
  lumper: "Lumper",
  parking: "Parking",
  repair: "Repair",
  parts: "Parts",
  supplies: "Supplies",
  permit: "Permit",
  insurance: "Insurance",
  wash: "Wash",
  fuel_tax: "Fuel tax",
  other: "Other",
};
export const categoryOf = ({ category }: Expense): string => CATEGORY[category];

export const METHOD = { ach: "ACH", check: "check", cash: "cash", card: "card", other: "other" };

/** The payment that stands. One changed on an older server since is judged by its status. */
const paidBack = ({ status, reimbursement }: Expense) => (status === "approved" ? reimbursement : null);
/** How it was paid back outside a statement: "By check 1042". */
export function paidHow(one: Expense): string {
  const back = paidBack(one);
  return [back && back.method !== "other" && `By ${METHOD[back.method]}`, back?.reference]
    .filter(Boolean)
    .join(" ");
}

/** What the office decided, and what that does to the driver's pay. */
export function verdict(one: Expense): { says: string; tone: Tone } {
  if (one.status === "submitted") return { says: "In review", tone: "plain" };
  if (one.status === "voided") return { says: "Voided", tone: "plain" };
  const { payEffect } = one;
  const back = paidBack(one);
  if (back) return { says: `${money(back.amount)} paid back ${dated(back.paidOn)}`, tone: "good" };
  if (payEffect?.kind === "deduct") {
    const off = `${money(payEffect.amount)} off your pay`;
    return { says: one.status === "rejected" ? `Rejected, ${off}` : off, tone: "watch" };
  }
  if (one.status === "rejected") return { says: "Rejected", tone: "watch" };
  if (payEffect) return { says: `${money(payEffect.amount)} back to you`, tone: "good" };
  return one.disposition === "partial"
    ? { says: `${money(one.approvedAmount ?? 0)} approved`, tone: "watch" }
    : { says: "Approved", tone: "good" };
}

// The kinds as plain text: a newer server has some that the SDK doesn't know yet.
const GROUPS: [string, string[]][] = [
  ["Trips", ["trip_pay"]],
  ["Tax-free per diem", ["per_diem"]],
  ["Taxable per diem", ["per_diem_excess"]],
  ["Minimum pay", ["minimum_pay", "minimum_pay_credit"]],
  ["Paid back", ["reimbursement"]],
  ["Adjustments", ["adjustment"]],
  ["Deductions", ["expense_deduction", "deduction", "carried_balance"]],
];
type Line = Settlement["lines"][number];
/** Trip pay that a company with a fixed total pays as per diem instead: taken off here, added back there. */
const movedOut = ({ detail }: Line) => detail?.perDiemFromPay === true;
// "5 days away paid as 4 at $80.00", on statements from before the server wrote "4 days at $80.00".
const LONG_DAYS = /[\d.]+ days? away paid as ([\d.]+)(?= )/;
/** A line's words, and its day where that says something: per diem is dated the end of the period. */
export function wording(line: Line): { says: string; on?: string } {
  if (movedOut(line)) return { says: "Less per diem" };
  // As text: the SDK doesn't know these kinds yet.
  const kind: string = line.kind;
  if (kind === "per_diem_excess") {
    const limit = line.detail?.irsLimit;
    return { says: `Over the ${typeof limit === "number" ? `${money(limit)} ` : ""}IRS limit` };
  }
  return kind === "per_diem"
    ? { says: line.description.replace(LONG_DAYS, (_, n) => `${n} ${n === "1" ? "day" : "days"}`) }
    : { says: line.description, on: line.occurredOn };
}
const groupOf = (line: Line) =>
  movedOut(line) ? "Trips" : (GROUPS.find(([, kinds]) => kinds.includes(line.kind))?.[0] ?? "Other");

/** Every line is in one of them, or the lines wouldn't add up to the total. */
export function grouped(lines: Line[]) {
  return [...GROUPS.map(([name]) => name), "Other"]
    .map((name) => {
      const mine = lines.filter((line) => groupOf(line) === name);
      return { name, lines: [...mine.filter((line) => !movedOut(line)), ...mine.filter(movedOut)] };
    })
    .filter((group) => group.lines.length);
}

/** The driver's own trip pay that is left as wages, where per diem was taken out of it. */
export function wagesLeft({ driverId, lines }: Pick<Settlement, "driverId" | "lines">): number | undefined {
  if (!lines.some(movedOut)) return undefined;
  const own = lines.filter(
    (line) => movedOut(line) || (line.kind === "trip_pay" && line.driverId === driverId),
  );
  return own.reduce((sum, { amount }) => sum + Math.round((amount ?? 0) * 100), 0) / 100;
}

const day = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
const dayYear = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  month: "short",
  day: "numeric",
  year: "numeric",
});
/** "Dec 17", of a plain date, with the year unless it is this one. */
export const dated = (on: string, now = new Date()): string =>
  (on.startsWith(`${now.getFullYear()}-`) ? day : dayYear).format(new Date(`${on.slice(0, 10)}T00:00:00Z`));
/** "Dec 17", where the year stands beside it. */
export const inYear = (on: string): string => day.format(new Date(`${on}T00:00:00Z`));
export const period = ({ periodStart, periodEnd }: Settlement): string =>
  `${dated(periodStart)} to ${dated(periodEnd)}`;
