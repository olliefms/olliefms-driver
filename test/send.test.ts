import { OllieApiError, type OllieClient, OllieNetworkError } from "@olliefms/sdk";
import { QueryClient } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { createOutbox, type Entry } from "../src/outbox.js";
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

it("sends a time", async () => {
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
  expect(await send(person.client, entry())).toEqual({
    refused: expect.stringContaining("Someone else has entered"),
    saw: T(2),
  });
  const truck = server(trip([stop("a", { actualArrival: T(2), arrivalSource: "geofence" })]));
  expect(await send(truck.client, entry({ at: 0 }))).toBe("done");
  expect(truck.updateStop).toHaveBeenCalledOnce();
});

it("says that a stop is gone", async () => {
  const { client } = server(trip([stop("b")]));
  expect(await send(client, entry({ at: 0 }))).toEqual({ refused: "This stop is no longer on the trip." });
});

it("sends again what it held back, once the driver has seen why", async () => {
  const { client, updateStop } = server(trip([stop("a", { actualArrival: T(2), arrivalSource: "manual" })]));
  const rows = new Map<string, Entry>();
  const box = createOutbox({
    all: async () => [...rows.values()],
    put: async (one) => !!rows.set(one.id, one),
    remove: async (id) => rows.delete(id),
  });
  await box.open("dale", (one) => send(client, one));
  const { id: _, key: __, owner: ___, at: ____, ...made } = entry();
  const { id } = await box.add(made);
  await vi.waitFor(() => expect(box.entries()[0]?.problem).toBeTruthy());
  await box.retry(id);
  await vi.waitFor(() => expect(box.entries()).toEqual([]));
  expect(updateStop).toHaveBeenCalledOnce();
});

it("clears one taken back only where the server has it", async () => {
  const never = server();
  expect(await send(never.client, entry({ tried: true, undone: true }))).toBe("done");
  expect(never.updateStop).not.toHaveBeenCalled();
  const got = server(trip([stop("a", { actualArrival: T(3), arrivalSource: "manual" })]));
  expect(await send(got.client, entry({ tried: true, undone: true }))).toBe("done");
  expect(got.updateStop).toHaveBeenCalledWith("t", "a", { actualArrival: null }, { idempotencyKey: "k" });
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
