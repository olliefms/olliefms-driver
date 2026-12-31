import { OllieApiError, type OllieClient } from "@olliefms/sdk";
import { expect, it, vi } from "vitest";
import { can, hasFeature, whyNot } from "../src/may.js";
import { linkOf } from "../src/notices/model.js";
import { type Entry, outbox } from "../src/outbox.js";
import { plain } from "../src/problem.js";
import { withdraw } from "../src/scan/withdraw.js";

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

const off = Object.assign(Object.create(OllieApiError.prototype), {
  status: 403,
  code: "feature-off",
  fields: [],
  detail: "Your company has switched expenses off. Its records can still be read.",
});

it("says that the company switched it off", () => {
  expect(plain(off)).toBe("Your company has switched this off.");
  expect(whyNot(me([]), "expenses.list", "No")).toBe("Your company has switched this off");
  expect(whyNot(me(["expenses"]), "expenses.list", "No")).toBe("No");
});

it("links an alert only to a page that opens", () => {
  const receipt = { path: "/expenses/e1", payload: {} };
  expect(linkOf(me(["expenses"]), receipt)).toBe("/pay/receipts/e1");
  expect(linkOf(me([]), receipt)).toBeUndefined();
  const receipts = { path: "/expenses", payload: {} };
  expect(linkOf(me(["expenses"]), receipts)).toBe("/pay?show=receipts");
  expect(linkOf(me([]), receipts)).toBeUndefined();
  expect(linkOf(me([]), { path: "/trips/t1", payload: {} })).toBe("/trips/t1");
  const bonus = { path: "/drivers/d1/bonuses", payload: {} };
  const paid = (features: string[]) => ({ ...me(features), scopes: ["driver-settlements:read:self"] });
  expect(linkOf(paid(["driver_pay"]), bonus)).toBe("/pay/bonuses");
  expect(linkOf(paid([]), bonus)).toBeUndefined();
  expect(linkOf(me(["driver_pay"]), bonus)).toBeUndefined();
});

it("lets go of a receipt that can't be deleted at the office only when told to", async () => {
  const takeBack = vi.spyOn(outbox, "takeBack").mockResolvedValue(true);
  const client = { expenses: { delete: () => Promise.reject(off) } } as unknown as OllieClient;
  const entry = { id: "e", what: { kind: "paper", receipt: {}, expense: "x" } } as unknown as Entry;
  // To change it, a second one would be sent beside the first.
  expect(await withdraw(client, entry)).toBe("Your company has switched this off.");
  expect(takeBack).not.toHaveBeenCalled();
  expect(await withdraw(client, entry, true)).toBeUndefined();
  expect(takeBack).toHaveBeenCalledWith("e");
  takeBack.mockRestore();
});
