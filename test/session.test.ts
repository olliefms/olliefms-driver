import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { asked, createSession, safePath, subjectOf } from "../src/auth/session.js";
import { closedNow, setClosed } from "../src/closed.js";
import { plain } from "../src/problem.js";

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
  ["/sign-in", "/"],
  ["/sign-in/", "/"],
  ["/sign-in/x", "/sign-in/x"],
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

it("tells from the ID token whether it is the same person", () => {
  const token = (claims: object) => ({
    access_token: "a",
    token_type: "Bearer",
    id_token: `h.${btoa(JSON.stringify(claims)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "")}.s`,
  });
  const dale = subjectOf(token({ iss: "https://a.example", sub: "dale", name: "~~??>>" }));
  expect(dale).toBe(subjectOf(token({ iss: "https://a.example", sub: "dale" })));
  expect(dale).not.toBe(subjectOf(token({ iss: "https://b.example", sub: "dale" })));
  // Not known: never taken for the same.
  expect(subjectOf(token({ iss: "https://a.example" }))).toBeUndefined();
  expect(subjectOf({ access_token: "a", token_type: "Bearer" })).toBeUndefined();
  expect(subjectOf(null)).toBeUndefined();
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

const suspension = () => {
  const server = { suspended: true, brand: 0, paths: [] as string[] };
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
    const { pathname } = new URL(String(url));
    server.paths.push(pathname);
    if (server.brand && pathname === "/v1/brand") return json(server.brand, {});
    if (server.suspended)
      return json(403, { type: "https://olliefms.org/problems/tenant-suspended", status: 403 });
    if (pathname.endsWith("oauth-protected-resource"))
      return json(200, { resource: config.server, authorization_servers: [config.server] });
    if (pathname.endsWith("openid-configuration"))
      return json(200, { issuer: config.server, token_endpoint: `${config.server}/token` });
    if (pathname === "/token") return json(200, { access_token: "b", refresh_token: "s", expires_in: 900 });
    return json(200, { id: "dale", company: { status: "active" } });
  });
  localStorage.setItem(SIGN_IN, "one");
  localStorage.setItem(ME, JSON.stringify({ id: "one", me: { id: "dale" } }));
  // The sign-in has run out, so it is the renewal that is refused.
  localStorage.setItem(TOKENS, JSON.stringify({ access_token: "a", refresh_token: "r", expires_at: 1 }));
  return server;
};
afterEach(() => {
  vi.restoreAllMocks();
  setClosed(null);
});

it("asks a suspended company's server only whether it still is, and stays the same driver", async () => {
  const server = suspension();
  const session = createSession(config);
  // Whichever request finds out: here one of the outbox's.
  const failed = await session
    .clientNow()
    .trips.get("t")
    .catch((e) => e);
  expect(plain(failed)).toBe("Your company's account is suspended.");
  expect(closedNow()).toBe("suspended");
  expect(session.signedIn()).toBe(true);
  server.paths.length = 0;
  await expect(session.client.trips.get("t")).rejects.toThrow();
  await expect(session.clientNow().trips.get("t")).rejects.toThrow();
  expect(server.paths).toEqual([]);
  expect(await session.readMe()).toEqual({ id: "dale" });
  expect(server.paths).toEqual(["/v1/brand"]);
  // A server in trouble says nothing of it.
  server.brand = 502;
  await session.readMe();
  expect(closedNow()).toBe("suspended");
  server.brand = 0;
  server.suspended = false;
  expect(await session.readMe()).toMatchObject({ company: { status: "active" } });
  expect(closedNow()).toBeNull();
  expect(session.signedIn()).toBe(true);
});

it("finds a closed company suspended, and takes no other failure for an answer", async () => {
  const server = suspension();
  localStorage.setItem(ME, JSON.stringify({ id: "one", me: { id: "dale", company: { status: "closed" } } }));
  const session = createSession(config);
  expect(closedNow()).toBe("closed");
  await session.readMe();
  expect(closedNow()).toBe("suspended");
  session.forget();
  expect(closedNow()).toBeNull();
  server.suspended = false;
  await expect(session.readMe()).rejects.toThrow();
});

it("says at sign-in that the company is suspended", async () => {
  suspension();
  const failed = await createSession({ ...config, server: "https://never-read.example.com" })
    .signIn("/")
    .catch((e) => e);
  expect(plain(failed)).toBe("Your company's account is suspended.");
});
