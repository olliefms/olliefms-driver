import { QueryClient } from "@tanstack/react-query";
import { expect, it } from "vitest";
import { bringBack, without } from "../src/kept.js";

it("shows what was kept with its age, and reads it again however young it is", () => {
  const queries = new QueryClient({ defaultOptions: { queries: { staleTime: 60_000 } } });
  const at = Date.now() - 1_000;
  bringBack(queries, [[["trips", "open"], ["a trip"], at]]);
  const state = queries.getQueryState(["trips", "open"]);
  expect(state).toMatchObject({ data: ["a trip"], dataUpdatedAt: at, isInvalidated: true });
});

it("does not put a copy that comes late over what the server has said since", () => {
  const queries = new QueryClient();
  queries.setQueryData(["trips", "open"], ["new"]);
  bringBack(queries, [[["trips", "open"], ["old"], Date.now() - 1_000]]);
  expect(queries.getQueryData(["trips", "open"])).toEqual(["new"]);
});

it("keeps no alert that says an amount", () => {
  const items = [{ type: "trip.changed" }, { type: "settlement.approved" }, { type: "expense.reviewed" }];
  expect(without(["notices", "list"], items)).toEqual([{ type: "trip.changed" }]);
});
