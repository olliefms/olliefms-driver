import { expect, it } from "vitest";
import { pageOf } from "../src/notices/model.js";
import { type Expense, paidHow, verdict } from "../src/pay/model.js";
import { likely, likelyKind, placeFor, places } from "../src/scan/kinds.js";
import { amountOf, gallonsOf, money } from "../src/ui/money.js";
import { stop, trip } from "./trips.js";

const T = (hour: number) => new Date(Date.UTC(2026, 11, 23, hour)).toISOString();

it("guesses the stop the driver is at or was at last, and its paper", () => {
  const pickup = stop("a", { type: "pickup", actualArrival: T(1), actualDeparture: T(2) });
  const delivery = stop("b");
  expect(likely(places(trip([stop("x")]), undefined))?.stop.id).toBe("x");
  const rolling = likely(places(trip([pickup, delivery]), undefined));
  expect([rolling?.stop.id, likelyKind(rolling)]).toEqual(["a", "bol"]);
  // A POD photographed at the dock before pressing Arrive.
  const both = places(trip([pickup, delivery]), undefined);
  expect(placeFor("pod", both[0], both)?.stop.id).toBe("b");
  const there = likely(places(trip([pickup, { ...delivery, actualArrival: T(5) }]), undefined));
  expect([there?.stop.id, likelyKind(there)]).toEqual(["b", "pod"]);
  // The next trip is sent out the moment the last one ends, and the POD is still in the driver's hand.
  const done = trip([{ ...delivery, actualArrival: T(5), actualDeparture: T(6) }], { status: "delivered" });
  expect(likely(places(trip([stop("c")]), done))?.stop.id).toBe("b");
  expect(likelyKind(undefined)).toBe("receipt");
});

it("reads amounts as people type them, and nothing else", () => {
  expect(["145", "$1,234.50", ".5", "12."].map(amountOf)).toEqual([145, 1234.5, 0.5, 12]);
  for (const typed of ["", "0", "-5", "1.234", "12a", "1e3", "1000001"])
    expect(amountOf(typed)).toBeUndefined();
  expect(gallonsOf("100.234")).toBe(100.234);
  expect(money(-20)).toBe("−$20.00");
});

it("says what a decision does to the driver's pay", () => {
  const one = (more: object) =>
    verdict({ status: "approved", disposition: "approved", payEffect: null, ...more } as Expense).says;
  expect(one({ status: "submitted" })).toBe("In review");
  expect(one({})).toBe("Approved");
  expect(one({ payEffect: { kind: "reimburse", amount: 145 } })).toBe("$145.00 back to you");
  expect(one({ status: "rejected", payEffect: { kind: "deduct", amount: 9 } })).toBe(
    "Rejected, $9.00 off your pay",
  );
  expect(one({ status: "rejected" })).toBe("Rejected");
  // Paid back by itself, it is no longer to come.
  const reimbursement = { paidOn: "2099-12-30", method: "check", reference: "1042", amount: 120 };
  const paid = { payEffect: { kind: "reimburse", amount: 145 }, reimbursement };
  expect(one(paid)).toBe("$120.00 paid back Dec 30, 2099");
  expect(one({ ...paid, disposition: "partial", approvedAmount: 120 })).toBe(
    "$120.00 paid back Dec 30, 2099",
  );
  expect(one({ ...paid, status: "rejected", payEffect: null })).toBe("Rejected");
  expect(one({ ...paid, status: "voided" })).toBe("Voided");
  const how = (more: object) =>
    paidHow({ status: "approved", reimbursement: { ...reimbursement, ...more } } as Expense);
  expect(how({})).toBe("By check 1042");
  expect(how({ method: "ach", reference: null })).toBe("By ACH");
  expect(how({ method: "other", reference: null })).toBe("");
  expect(how({ method: "other" })).toBe("1042");
  expect(paidHow({ status: "approved" } as Expense)).toBe("");
  expect(paidHow({ status: "voided", reimbursement } as Expense)).toBe("");
});

it("opens an alert's own page, and no other address", () => {
  expect(pageOf("/expenses/e1")).toBe("/pay/receipts/e1");
  expect(pageOf("/expenses")).toBe("/pay?show=receipts");
  expect(pageOf("/settlements/s1")).toBe("/pay/statements/s1");
  for (const path of ["/constructor/x", "/invoices/1", "//evil.example/x", "/trips/a/b"])
    expect(pageOf(path)).toBeUndefined();
});
