import { OllieApiError } from "@olliefms/sdk";
import { expect, it } from "vitest";
import { can, hasFeature } from "../src/may.js";
import { plain } from "../src/problem.js";

const me = (features?: string[]) => ({
  scopes: ["expenses:read:self", "expenses:write:self", "trips:read:self"],
  scopePrefix: "",
  ...(features && { features }),
});

it("offers what the access allows, less what the company switched off", () => {
  expect(can(me(["expenses"]), "expenses.create")).toBe(true);
  expect(can(me([]), "expenses.create")).toBe(false);
  expect(can(me(["expenses", "driver_pay"]), "settlements.list")).toBe(false);
  // One of them off is enough.
  expect(can(me([]), "trips.get", "expenses.create")).toBe(false);
  expect(can(me([]), "trips.get")).toBe(true);
});

it("takes everything as on where the server doesn't say", () => {
  expect(can(me(), "expenses.create")).toBe(true);
  expect(hasFeature(me(), "maintenance")).toBe(true);
});

it("says that the company switched it off", () => {
  const off = Object.assign(Object.create(OllieApiError.prototype), {
    status: 403,
    code: "feature-off",
    fields: [],
    detail: "Your company has switched expenses off. Its records can still be read.",
  });
  expect(plain(off)).toBe("Your company has switched this off.");
});
