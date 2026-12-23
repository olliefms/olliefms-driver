import { OllieApiError, type OllieClient, OllieNetworkError } from "@olliefms/sdk";
import { QueryClient } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import type { Entry } from "../src/outbox.js";
import { sendEntry } from "../src/send.js";
import { stop, trip } from "./trips.js";

const T = (hour: number) => new Date(Date.UTC(2026, 11, 23, hour)).toISOString();
const entry = (more: Partial<Entry> = {}): Entry => ({
  id: "e",
  key: "k",
  owner: "dale",
  at: Date.now(),
  trip: "t",
  tripNumber: "1",
  stop: "a",
  stopName: "a",
  timezone: "America/Chicago",
  what: { kind: "time", field: "actualArrival", to: T(3), was: null },
  ...more,
});
const server = (now = trip([stop("a")]), updateStop = vi.fn(async () => now)) => ({
  updateStop,
  client: { trips: { get: async () => now, updateStop } } as unknown as OllieClient,
});
const send = (client: OllieClient, one: Entry) => sendEntry(client, new QueryClient(), one);

it("sends a fresh one without asking first", async () => {
  const { client, updateStop } = server();
  expect(await send(client, entry())).toBe("done");
  expect(updateStop).toHaveBeenCalledWith("t", "a", { actualArrival: T(3) }, { idempotencyKey: "k" });
});

it("does not send again what got through the first time", async () => {
  const { client, updateStop } = server(trip([stop("a", { actualArrival: T(3), arrivalSource: "manual" })]));
  expect(await send(client, entry({ tried: true }))).toBe("done");
  expect(updateStop).not.toHaveBeenCalled();
});

it("does not write an old time over one that a person entered since, but does over the truck's own", async () => {
  const person = server(trip([stop("a", { actualArrival: T(2), arrivalSource: "manual" })]));
  expect(await send(person.client, entry({ at: 0 }))).toEqual({
    refused: expect.stringContaining("Dispatch has entered"),
  });
  const truck = server(trip([stop("a", { actualArrival: T(2), arrivalSource: "geofence" })]));
  expect(await send(truck.client, entry({ at: 0 }))).toBe("done");
  expect(truck.updateStop).toHaveBeenCalledOnce();
});

it("says that a stop is gone", async () => {
  const { client } = server(trip([stop("b")]));
  expect(await send(client, entry({ at: 0 }))).toEqual({ refused: "This stop is no longer on the trip." });
});

const failing = (error: Error) =>
  server(
    undefined,
    vi.fn(async () => {
      throw error;
    }),
  ).client;
const answer = (status: number, code: string) =>
  Object.assign(Object.create(OllieApiError.prototype), { status, code, fields: [], detail: "Not in order" });

it("waits out a lost connection, a busy server and an ended sign-in, and keeps a refusal", async () => {
  const lost = Object.create(OllieNetworkError.prototype);
  for (const error of [lost, answer(503, "x"), answer(429, "x"), answer(401, "x")])
    expect(await send(failing(error), entry())).toBe("later");
  expect(await send(failing(answer(409, "stop-order")), entry())).toEqual({ refused: "Not in order." });
});
