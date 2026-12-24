import { expect, it } from "vitest";
import { parseConfig } from "../src/config.js";

const origin = "https://fleet.example.com";
const parse = (raw: unknown) => parseConfig(raw, origin);

it("needs nothing when the server shares the app's address", () => {
  expect(parse({})).toEqual({ server: origin, clientId: "olliefms-driver" });
});

it("takes every setting, and drops a slash after the server", () => {
  expect(
    parse({ server: "https://api.example.com/", clientId: "web", theme: "/themes/a/theme.json", scope: "x" }),
  ).toEqual({
    server: "https://api.example.com",
    clientId: "web",
    theme: `${origin}/themes/a/theme.json`,
    scope: "x",
  });
});

it.each([
  [null, "one object"],
  [[], "one object"],
  [{ server: 4 }, '"server" must be text'],
  [{ server: "api.example.com" }, "not a web address"],
  [{ server: "http://api.example.com" }, "https://"],
  [{ server: "https://.example.com" }, "No company goes with this address: fleet.example.com"],
  [{ server: "https://{tenant}.example.com" }, "has to fill in https://{tenant}"],
  [{ server: "https://api.example.com?x=1" }, "plain address"],
  [{ theme: "https://elsewhere.example/theme.json" }, "own address"],
])("refuses %j", (raw, reason) => {
  expect(() => parse(raw)).toThrow(reason);
});

it("takes the office app's address, in the same way as the server's", () => {
  expect(parse({ officeApp: "https://office.example.com" }).officeApp).toBe("https://office.example.com/");
  expect(parse({ officeApp: "" })).not.toHaveProperty("officeApp");
  // It is only a link: the app opens without it.
  for (const [officeApp, reason] of [
    ["javascript:alert(1)", '"officeApp" must start with https://'],
    ["office.example.com", '"officeApp" is not a web address'],
    ["https://{tenant}.example.com", "has to fill in"],
  ] as const) {
    const config = parse({ officeApp });
    expect(config).not.toHaveProperty("officeApp");
    expect(config.problem).toContain(reason);
  }
  // An address with no company in it.
  expect(parse({ officeApp: "https://.example.com" })).toEqual(parse({}));
});

it("opens with a setting it doesn't know, and names it", () => {
  expect(parse({ sever: "https://a.example" }).unknown).toEqual(["sever"]);
});

it("allows http for a server on this computer", () => {
  expect(parse({ server: "http://localhost:3000" }).server).toBe("http://localhost:3000");
});
