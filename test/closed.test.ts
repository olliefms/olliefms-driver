import { createClient, OllieNetworkError } from "@olliefms/sdk";
import { afterEach, expect, it, vi } from "vitest";
import { closedIn, closedNow, setClosed, unlessClosed } from "../src/closed.js";
import { createOutbox, type Entry } from "../src/outbox.js";
import { plain } from "../src/problem.js";
import { refused } from "../src/save.js";

const SERVER = "https://api.example.com";
const problem = (status: number, code: string) =>
  new Response(JSON.stringify({ type: `https://olliefms.org/problems/${code}`, status }), {
    status,
    headers: { "content-type": "application/problem+json" },
  });
const clientOf = (send: typeof fetch) =>
  createClient({ baseUrl: SERVER, auth: "t", fetch: unlessClosed(SERVER, send) });

afterEach(() => setClosed(false));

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
  expect(closedNow()).toBe(true);
  await client.trips.get("t").catch(() => {});
  expect(send).toHaveBeenCalledTimes(1);
  await client.me.get();
  expect(send).toHaveBeenCalledTimes(2);
});

it("leaves every other refusal as it is", async () => {
  const failed = await clientOf(async () => problem(403, "forbidden"))
    .trips.get("t")
    .catch((e) => e);
  expect(refused(failed)).toBe(true);
  expect(closedNow()).toBe(false);
});

it("reads it from who is signed in, and takes an older server's company as open", () => {
  expect(closedIn({ company: { status: "closed" } })).toBe(true);
  expect(closedIn({ company: { status: "active" } })).toBe(false);
  expect(closedIn({})).toBe(false);
  expect(closedIn(undefined)).toBe(false);
});

it("holds what is entered while the account is closed, and sends it once it opens", async () => {
  const rows = new Map<string, Entry>();
  const box = createOutbox({
    all: async () => [...rows.values()],
    pages: async () => undefined,
    put: async (one) => !!rows.set(one.id, one),
    remove: async (id) => rows.delete(id),
  });
  const send = vi.fn(async () => "done" as const);
  setClosed(true);
  await box.open("dale", send);
  await box.add({
    trip: "t",
    tripNumber: "1",
    stop: "a",
    stopName: "a",
    timezone: "America/Chicago",
    what: { kind: "time", field: "actualArrival", to: new Date().toISOString(), was: null },
  });
  await box.flush();
  expect(send).not.toHaveBeenCalled();
  expect(box.entries()).toMatchObject([{ what: { kind: "time" } }]);
  expect(box.entries()[0]?.problem).toBeUndefined();
  setClosed(false);
  await vi.waitFor(() => expect(box.entries()).toEqual([]));
  expect(send).toHaveBeenCalledOnce();
});
