import { beforeEach, expect, it, vi } from "vitest";
import { asked, createSession, safePath } from "../src/auth/session.js";
import { closedNow, setClosed } from "../src/closed.js";

const config = {
  server: "https://api.example.com",
  clientId: "olliefms-driver",
};
const TOKENS = "olliefms-driver.tokens:olliefms-driver@https://api.example.com";
const SIGN_IN = "olliefms-driver.sign-in-id:olliefms-driver@https://api.example.com";
const ME = "olliefms-driver.me:olliefms-driver@https://api.example.com";

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

it.each([
  ["/loads?view=week#a", "/loads?view=week#a"],
  ["https://evil.example/", "/"],
  ["//evil.example/x", "/"],
  ["/\\evil.example", "/"],
  ["javascript:alert(1)", "/"],
  ["/callback?code=x", "/"],
  [undefined, "/"],
])("goes back to %j as %j", (given, expected) => {
  expect(safePath(given)).toBe(expected);
});

it("hears another tab sign in and out, but not a token being renewed", () => {
  const session = createSession(config);
  const changed = vi.fn();
  session.onChange(changed);
  const other = (value: string | null) => {
    if (value === null) localStorage.removeItem(TOKENS);
    else localStorage.setItem(TOKENS, value);
    dispatchEvent(new StorageEvent("storage", { key: TOKENS, newValue: value }));
  };
  other('{"access_token":"a"}');
  expect(changed).toHaveBeenCalledTimes(1);
  expect(session.signedIn()).toBe(true);
  other('{"access_token":"b"}');
  expect(changed).toHaveBeenCalledTimes(1);
  other(null);
  expect(changed).toHaveBeenCalledTimes(2);
  expect(session.signedIn()).toBe(false);
});

it("keeps who is signed in until they leave, and never an answer that comes too late", async () => {
  localStorage.setItem(TOKENS, JSON.stringify({ access_token: "a", expires_at: Date.now() + 9e5 }));
  localStorage.setItem(SIGN_IN, "one");
  let answer = (_: Response) => {};
  vi.stubGlobal("fetch", () => new Promise<Response>((resolve) => (answer = resolve)));
  const me = () => new Response('{"id":"u1"}', { headers: { "content-type": "application/json" } });
  const session = createSession(config);

  const first = session.readMe();
  await vi.waitFor(() => answer(me()));
  await vi.waitFor(async () => {
    answer(me());
    expect(session.lastMe()?.id).toBe("u1");
  });
  await first;

  localStorage.setItem("olliefms-driver.seen", "{}");
  createSession(config);
  expect(localStorage.getItem("olliefms-driver.seen")).toBeNull();
  const late = session.readMe();
  await new Promise((resolve) => setTimeout(resolve, 20));
  session.forget();
  answer(me());
  await late;
  expect(session.lastMe()).toBeUndefined();
  expect(Object.keys(localStorage)).toEqual([]);
  vi.unstubAllGlobals();
});

it("refuses a callback it did not start", async () => {
  await expect(createSession(config).finishSignIn()).rejects.toThrow("another tab");
});

it("asks for a driver's own access only, as the server names it", () => {
  const offered = [
    "olliefms:trips:read",
    "olliefms:trips:read:self",
    "olliefms:users:write",
    "olliefms:me:read",
  ];
  expect(asked(offered)).toBe("openid offline_access olliefms:trips:read:self olliefms:me:read");
});

it("knows from the last answer, and then from the next, whether the company's account is closed", async () => {
  const answer = (status: string) => async () =>
    new Response(JSON.stringify({ id: "dale", company: { status } }), {
      headers: { "content-type": "application/json" },
    });
  localStorage.setItem(TOKENS, JSON.stringify({ accessToken: "a", expiresAt: Date.now() + 3_600_000 }));
  localStorage.setItem(SIGN_IN, "one");
  const send = vi.spyOn(globalThis, "fetch").mockImplementation(answer("closed"));
  await createSession(config).readMe();
  expect(closedNow()).toBe("closed");
  setClosed(null);
  const again = createSession(config);
  expect(closedNow()).toBe("closed");
  send.mockImplementation(answer("active"));
  await again.readMe();
  expect(closedNow()).toBeNull();
  send.mockRestore();
});

it("asks a suspended company's server only whether it still is, and stays the same driver", async () => {
  let suspended = true;
  const paths: string[] = [];
  const send = vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
    paths.push(new URL(String(url)).pathname);
    const body = suspended
      ? { type: "https://olliefms.org/problems/tenant-suspended", status: 403 }
      : { id: "dale", company: { status: "active" } };
    return new Response(JSON.stringify(body), {
      status: suspended ? 403 : 200,
      headers: { "content-type": "application/json" },
    });
  });
  localStorage.setItem(SIGN_IN, "one");
  localStorage.setItem(ME, JSON.stringify({ id: "one", me: { id: "dale" } }));
  // The sign-in has run out, so it is the renewal that is refused.
  localStorage.setItem(TOKENS, JSON.stringify({ access_token: "a", refresh_token: "r", expires_at: 1 }));
  const session = createSession(config);
  expect(await session.readMe()).toEqual({ id: "dale" });
  expect(closedNow()).toBe("suspended");
  expect(session.signedIn()).toBe(true);
  paths.length = 0;
  await expect(session.client.trips.get("t")).rejects.toThrow();
  expect(paths).toEqual([]);
  expect(await session.readMe()).toEqual({ id: "dale" });
  expect(paths).toEqual(["/v1/brand"]);
  suspended = false;
  localStorage.setItem(TOKENS, JSON.stringify({ access_token: "a", expires_at: Date.now() + 3_600_000 }));
  await session.readMe();
  expect(closedNow()).toBeNull();
  send.mockRestore();
});
