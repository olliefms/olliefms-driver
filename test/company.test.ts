import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { closedNow, setClosed } from "../src/closed.js";
import { askCompany, companyOf, NOBODY } from "../src/company.js";

const SERVER = "https://api.example.com";
const logoUrl = `/brand/logo/${"0".repeat(64)}.png`;
const answers = (res: Response) => vi.stubGlobal("fetch", async () => res);

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

it("reads the company, and leaves out what isn't a color or a logo of this server", () => {
  expect(companyOf({ brand: { name: "Acme", mainColor: "#c8102e", logoUrl } }, SERVER)).toEqual({
    name: "Acme",
    colors: { main: "#c8102e" },
    logo: SERVER + logoUrl,
  });
  expect(
    companyOf({ brand: { name: "Acme", mainColor: "red;", logoUrl: "//elsewhere.example/x.png" } }, SERVER),
  ).toEqual({ name: "Acme" });
  for (const none of [null, {}, { brand: null }, { brand: { name: " " } }, "x"])
    expect(companyOf(none, SERVER)).toBeNull();
});

it("tells no company from a server that can't say", async () => {
  answers(new Response(null, { status: 404 }));
  expect(await askCompany(SERVER)).toBe(NOBODY);
  answers(Response.json({ status: 404 }, { status: 404 }));
  expect(await askCompany(SERVER)).toBeNull();
  answers(Response.json({ status: 401 }, { status: 401 }));
  expect(await askCompany(SERVER)).toBeNull();
});

it("remembers the company for when there is no signal, for the same server only", async () => {
  answers(Response.json({ brand: { name: "Acme", mainColor: null, logoUrl: null } }));
  await askCompany(SERVER);
  vi.stubGlobal("fetch", async () => {
    throw new TypeError("Failed to fetch");
  });
  expect(await askCompany(SERVER)).toEqual({ name: "Acme" });
  expect(await askCompany("https://other.example.com")).toBeNull();
});

it("notices a suspended company, until the server says otherwise", async () => {
  answers(Response.json({ type: "https://olliefms.org/problems/tenant-suspended" }, { status: 403 }));
  await askCompany(SERVER);
  expect(closedNow()).toBe("suspended");
  answers(new Response(null, { status: 502 }));
  await askCompany(SERVER);
  expect(closedNow()).toBe("suspended");
  answers(Response.json({ brand: null }));
  await askCompany(SERVER);
  expect(closedNow()).toBeNull();
  setClosed(null);
});
