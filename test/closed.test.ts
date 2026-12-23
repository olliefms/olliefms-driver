import { createClient, type OllieClient, OllieNetworkError } from "@olliefms/sdk";
import { QueryClient } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { closedIn, closedNow, setClosed, unlessClosed } from "../src/closed.js";
import { createOutbox, type Entry } from "../src/outbox.js";
import { plain } from "../src/problem.js";
import { refused } from "../src/save.js";
import { sendEntry } from "../src/send.js";

const SERVER = "https://api.example.com";
const problem = (status: number, code: string) =>
  new Response(JSON.stringify({ type: `https://olliefms.org/problems/${code}`, status }), {
    status,
    headers: { "content-type": "application/problem+json" },
  });
const clientOf = (send: typeof fetch) =>
  createClient({ baseUrl: SERVER, auth: "t", fetch: unlessClosed(SERVER, send) });

const boxes: ReturnType<typeof createOutbox>[] = [];
const newBox = () => {
  const box = createOutbox(shelf());
  boxes.push(box);
  return box;
};
afterEach(async () => {
  // Or it would send again, and find the account closed, during the next test.
  for (const box of boxes.splice(0)) await box.open(null);
  setClosed(null);
});

it("asks a closed company's server once, and then only who is signed in", async () => {
  const send = vi.fn(async (url: unknown) =>
    String(url).endsWith("/v1/me")
      ? new Response("{}", { headers: { "content-type": "application/json" } })
      : problem(403, "company-closed"),
  );
  const client = clientOf(send as typeof fetch);
  const failed = await client.trips.get("t").catch((e) => e);
  expect(failed).toBeInstanceOf(OllieNetworkError);
  // No answer about what was entered.
  expect(refused(failed)).toBe(false);
  expect(plain(failed)).toBe("Your company's account is closed.");
  expect(closedNow()).toBe("closed");
  await client.trips.get("t").catch(() => {});
  expect(send).toHaveBeenCalledTimes(1);
  await client.me.get();
  expect(send).toHaveBeenCalledTimes(2);
});

it("takes a suspended company's refusal for no answer either", async () => {
  const send = vi.fn(async () => problem(403, "tenant-suspended"));
  const failed = await clientOf(send)
    .trips.get("t")
    .catch((e) => e);
  expect(refused(failed)).toBe(false);
  expect(plain(failed)).toBe("Your company's account is suspended.");
  expect(send).toHaveBeenCalledTimes(1);
});

it("leaves every other refusal as it is", async () => {
  const failed = await clientOf(async () => problem(403, "forbidden"))
    .trips.get("t")
    .catch((e) => e);
  expect(refused(failed)).toBe(true);
  expect(closedNow()).toBeNull();
});

it("reads it from who is signed in, and takes an older server's company as open", () => {
  expect(closedIn({ company: { status: "closed" } })).toBe("closed");
  expect(closedIn({ company: { status: "active" } })).toBeNull();
  expect(closedIn({})).toBeNull();
  expect(closedIn(undefined)).toBeNull();
});

const shelf = (rows = new Map<string, Entry>()) => ({
  all: async () => [...rows.values()],
  pages: async () => undefined,
  put: async (one: Entry) => !!rows.set(one.id, one),
  remove: async (id: string) => rows.delete(id),
});
const delay = {
  trip: "t",
  tripNumber: "1",
  stop: "a",
  stopName: "a",
  timezone: "America/Chicago",
  what: { kind: "delay" as const, reason: "traffic" as const, eta: null, notes: null },
};
const hold = async (client: OllieClient) => {
  const box = newBox();
  await box.open("dale", (one) => sendEntry(client, new QueryClient(), one));
  await box.add(delay);
  await vi.waitFor(() => expect(closedNow()).toBe("closed"));
  return box;
};

it("doesn't take the entry that found out for one that may have got through", async () => {
  const box = await hold(clientOf(async () => problem(403, "company-closed")));
  await vi.waitFor(() => expect(box.entries()).toMatchObject([{ tried: false }]));
  expect(box.entries()[0]?.problem).toBeUndefined();
});

it("does so where an earlier try got no answer", async () => {
  let times = 0;
  const box = await hold(
    clientOf(async () => {
      if (times++) return problem(403, "company-closed");
      throw new TypeError("Failed to fetch");
    }),
  );
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(box.entries()).toMatchObject([{ tried: true }]);
});

it("sends what waited for days without ever leaving the phone", async () => {
  const send = vi.fn(async () => new Response("{}", { headers: { "content-type": "application/json" } }));
  const client = clientOf(send);
  const box = newBox();
  setClosed("suspended");
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    await box.open("dale", (one) => sendEntry(client, new QueryClient(), one));
    await box.add(delay);
    vi.setSystemTime(Date.now() + 3 * 86_400_000);
    setClosed(null);
    await vi.waitFor(() => expect(box.entries()).toEqual([]));
    expect(send).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
});

it("holds what is entered while the account is closed, and sends it once it opens", async () => {
  const box = createOutbox(shelf());
  const send = vi.fn(async () => "done" as const);
  setClosed("closed");
  await box.open("dale", send);
  await box.add(delay);
  await box.flush();
  expect(send).not.toHaveBeenCalled();
  expect(box.entries()).toMatchObject([{ what: { kind: "delay" } }]);
  expect(box.entries()[0]?.problem).toBeUndefined();
  setClosed(null);
  await vi.waitFor(() => expect(box.entries()).toEqual([]));
  expect(send).toHaveBeenCalledOnce();
});
