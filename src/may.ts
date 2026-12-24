import { can as allowed, type OperationId } from "@olliefms/sdk";
import type { Me } from "./auth/session.js";

// What this driver is offered: what their access allows, less what their company has switched off.

/** The features of a company that this app shows something of, by the calls that belong to them. */
const FEATURES = {
  driver_pay: ["settlements.list", "settlements.get", "settlements.pdf"],
  expenses: [
    "expenses.list",
    "expenses.get",
    "expenses.create",
    "expenses.update",
    "expenses.resubmit",
    "expenses.delete",
  ],
  maintenance: ["me.reportDefect", "me.getDefect", "me.acknowledgeDefect"],
  inspections: [
    "me.inspectionForm",
    "me.submitInspection",
    "me.reviewInspection",
    "me.inspections",
    "me.getInspection",
    "me.inspectionPdf",
  ],
  hours_of_service: ["hos.available", "hos.hours.create", "trips.hoursPlan"],
  driver_tips: ["trips.tips", "trips.leaveTip", "trips.voteOnTip", "facilityTips.update"],
} as const satisfies Record<string, readonly OperationId[]>;
type Feature = keyof typeof FEATURES;

const featureOf = new Map<OperationId, Feature>(
  (Object.keys(FEATURES) as Feature[]).flatMap((name) => FEATURES[name].map((call) => [call, name] as const)),
);

type Holder = Pick<Me, "scopes" | "scopePrefix">;

/** Whether the company uses it. A server from before it could say has everything on. */
export function hasFeature(me: Holder, feature: Feature): boolean {
  const { features } = me as { features?: unknown };
  return !Array.isArray(features) || features.includes(feature);
}

/** Whether to offer what these calls do. */
export const can = (me: Holder, ...calls: OperationId[]): boolean =>
  allowed(me, ...calls) &&
  calls.every((call) => {
    const feature = featureOf.get(call);
    return !feature || hasFeature(me, feature);
  });

/** Why something can't be opened: the company's choice, or what this driver may do. */
export function whyNot(me: Holder, call: OperationId, otherwise: string): string {
  const feature = featureOf.get(call);
  return feature && !hasFeature(me, feature) ? "Your company has switched this off" : otherwise;
}
