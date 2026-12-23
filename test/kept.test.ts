import { QueryClient } from "@tanstack/react-query";
import { expect, it } from "vitest";
import { bringBack } from "../src/kept.js";

it("shows what was kept with its age, and reads it again however young it is", () => {
  const queries = new QueryClient({ defaultOptions: { queries: { staleTime: 60_000 } } });
  const at = Date.now() - 1_000;
  bringBack(queries, [[["trips", "open"], ["a trip"], at]]);
  const state = queries.getQueryState(["trips", "open"]);
  expect(state).toMatchObject({ data: ["a trip"], dataUpdatedAt: at, isInvalidated: true });
});
