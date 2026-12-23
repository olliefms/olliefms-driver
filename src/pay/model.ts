import type { Result } from "@olliefms/sdk";
import type { Tone } from "../trips/model.js";
import { money } from "../ui/money.js";

export type Expense = Result<"expenses.get">;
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

/** What the office decided, and what that does to the driver's pay. */
export function verdict(one: Expense): { says: string; tone: Tone } {
  if (one.status === "submitted") return { says: "In review", tone: "plain" };
  if (one.status === "voided") return { says: "Voided", tone: "plain" };
  const { payEffect } = one;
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

const GROUPS: [string, Settlement["lines"][number]["kind"][]][] = [
  ["Trips", ["trip_pay"]],
  ["Paid back", ["reimbursement"]],
  ["Adjustments", ["adjustment"]],
  ["Deductions", ["expense_deduction", "deduction", "carried_balance"]],
];
export const grouped = (lines: Settlement["lines"]) =>
  GROUPS.map(([name, kinds]) => ({ name, lines: lines.filter(({ kind }) => kinds.includes(kind)) })).filter(
    (group) => group.lines.length,
  );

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
export const period = ({ periodStart, periodEnd }: Settlement): string =>
  `${dated(periodStart)} to ${dated(periodEnd)}`;
