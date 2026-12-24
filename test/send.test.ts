import { OllieApiError, type OllieClient, OllieNetworkError } from "@olliefms/sdk";
import { QueryClient } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import type { Paper } from "../src/outbox.js";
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
    pages: async () => undefined,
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

const receipt: Paper = {
  kind: "paper",
  type: "fuel_receipt",
  label: "Fuel",
  note: null,
  receipt: {
    category: "fuel",
    amount: 412.6,
    paidBy: "company",
    vendor: "Loves",
    on: null,
    gallons: 100,
    fuel: "def",
    state: "TN",
  },
};
async function* those(...items: unknown[]) {
  yield* items;
}
const office = (more = {}) => {
  const documents = { create: vi.fn(async () => ({ id: "d" })) };
  const expenses = {
    create: vi.fn(async () => ({ id: "e" })),
    listAll: vi.fn(() => those()),
    resubmit: vi.fn(async () => ({})),
    update: vi.fn(async () => ({})),
    get: vi.fn(async () => ({ status: "rejected", notes: "Pump 4" })),
    ...more,
  };
  return { documents, expenses, client: { documents, expenses } as unknown as OllieClient };
};
const paper = (what: Paper, more: Partial<Entry> = {}) => entry({ what, stop: "", trip: "", ...more });
const photos = async () => [new ArrayBuffer(3)];

it("enters a receipt, then files its paper with it", async () => {
  const { client, documents, expenses } = office();
  const queries = new QueryClient();
  const half = await sendEntry(client, queries, paper(receipt), photos);
  expect(expenses.create).toHaveBeenCalledWith(
    expect.objectContaining({ amount: 412.6, quantity: 100, fuelType: "def", jurisdiction: "TN" }),
    { idempotencyKey: "k" },
  );
  expect(half).toEqual({ next: { ...receipt, expense: "e" } });
  expect(await sendEntry(client, queries, paper((half as { next: Paper }).next), photos)).toBe("done");
  expect(expenses.create).toHaveBeenCalledOnce();
  expect(documents.create).toHaveBeenCalledWith(
    expect.objectContaining({
      metadata: { type: "fuel_receipt", notes: null, links: [{ kind: "expense", id: "e" }] },
    }),
    { idempotencyKey: "k" },
  );
});

it("does not ask for the same money twice, days later", async () => {
  const same = {
    id: "mine",
    documentIds: [],
    submittedBy: "dale",
    category: "fuel",
    amount: 412.6,
    vendor: "Loves",
  };
  const { client, expenses } = office({ listAll: () => those({ ...same, amount: 5 }, same) });
  const old = paper(receipt, { tried: true, at: Date.now() - 3 * 86_400_000 });
  expect(await sendEntry(client, new QueryClient(), old, photos)).toEqual({
    next: { ...receipt, expense: "mine" },
  });
  expect(expenses.create).not.toHaveBeenCalled();
});

it("puts a lumper on the trip whose stop was chosen, not the one that has begun since", async () => {
  const { client, expenses } = office();
  await sendEntry(client, new QueryClient(), entry({ what: receipt }), photos);
  expect(expenses.create).toHaveBeenCalledWith(expect.objectContaining({ tripId: "t" }), expect.anything());
});

it("files a POD to its stop, and says when its photos are gone", async () => {
  const { client, documents } = office();
  const pod = entry({ what: { kind: "paper", type: "pod", label: "POD", note: "2 short" } });
  expect(await sendEntry(client, new QueryClient(), pod, photos)).toBe("done");
  expect(documents.create).toHaveBeenCalledWith(
    expect.objectContaining({
      metadata: { type: "pod", notes: "2 short", links: [{ kind: "tripStop", id: "a" }] },
    }),
    { idempotencyKey: "k" },
  );
  expect(await sendEntry(client, new QueryClient(), pod)).toEqual({
    refused: expect.stringContaining("Scan it again"),
  });
});

it("sends a rejected receipt back, as it was or with another amount, once", async () => {
  const again = (amount: number | null): Paper => ({
    ...receipt,
    receipt: undefined as never,
    note: "See page 2",
    expense: "e",
    uploaded: true,
    again: { amount },
  });
  const one = office();
  expect(await sendEntry(one.client, new QueryClient(), paper(again(null)))).toBe("done");
  expect(one.expenses.resubmit).toHaveBeenCalledWith("e", { note: "See page 2" }, { idempotencyKey: "k" });
  expect(await sendEntry(one.client, new QueryClient(), paper(again(20)))).toBe("done");
  expect(one.expenses.update).toHaveBeenCalledWith(
    "e",
    { amount: 20, notes: "Pump 4. See page 2" },
    { idempotencyKey: "k" },
  );
  const sent = office({ get: async () => ({ status: "submitted" }) });
  expect(await sendEntry(sent.client, new QueryClient(), paper(again(null)))).toBe("done");
  expect(sent.expenses.resubmit).not.toHaveBeenCalled();
  const decided = office({ get: async () => ({ status: "approved" }) });
  expect(await sendEntry(decided.client, new QueryClient(), paper(again(20)))).toEqual({
    refused: expect.stringContaining("decided"),
  });
});

it("leaves a tip, and not twice when it may have got there days ago", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const leaveTip = vi.fn(async () => ({}));
  const tips = {
    items: [
      {
        stopIds: ["a"],
        tips: [{ mine: true, topic: "entrance", text: "Use gate 4", answer: null, lastConfirmedAt: T(0) }],
      },
    ],
  };
  const client = { trips: { leaveTip, tips: async () => tips } } as unknown as OllieClient;
  const tip = { kind: "tip", topic: "entrance", answer: null, text: "Use gate 4" } as const;
  expect(await send(client, entry({ what: tip }))).toBe("done");
  expect(leaveTip).toHaveBeenCalledWith(
    "t",
    "a",
    { topic: "entrance", answer: null, text: "Use gate 4" },
    { idempotencyKey: "k" },
  );
  const old = { tried: true, at: Date.parse(T(0)) - 1_000 };
  vi.setSystemTime(Date.parse(T(0)) + 2 * 86_400_000);
  expect(await send(client, entry({ what: tip, ...old }))).toBe("done");
  expect(leaveTip).toHaveBeenCalledOnce();
  // Another answer, or the same one again on a later visit, is news.
  await send(client, entry({ what: { ...tip, answer: "nearby" }, ...old }));
  await send(client, entry({ what: tip, ...old, at: Date.parse(T(1)) }));
  expect(leaveTip).toHaveBeenCalledTimes(3);
  vi.useRealTimers();
});

it("lets go of a vote on a tip that is gone", async () => {
  const gone = new OllieApiError("trips.voteOnTip", 404, { type: "https://olliefms.org/problems/not-found" });
  let tips = async () => ({ items: [{ stopIds: ["a"], tips: [] as object[] }] });
  const client = {
    trips: { voteOnTip: async () => Promise.reject(gone), tips: () => tips() },
  } as unknown as OllieClient;
  const vote = { kind: "vote", tip: "x", verdict: "confirm", words: "Scale: Yes" } as const;
  expect(await send(client, entry({ what: vote }))).toBe("done");
  // A trip that went to somebody else is not the same, and the driver hears of it.
  tips = () => Promise.reject(gone);
  expect(await send(client, entry({ what: vote }))).toEqual({
    refused: expect.stringContaining("no longer yours"),
  });
});

it("keeps what a company takes no more, but asks nothing of the driver where nobody waits for it", async () => {
  const off = failing(answer(403, "feature-off"));
  expect(await send(off, entry())).toEqual({ refused: "Your company has switched this off." });
  const seen = { me: { acknowledgeDefect: async () => Promise.reject(answer(403, "feature-off")) } };
  expect(
    await send(
      seen as unknown as OllieClient,
      entry({ what: { kind: "seen", defect: "d", words: "12, Tires" } }),
    ),
  ).toBe("done");
});
