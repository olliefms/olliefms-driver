import { expect, it } from "vitest";
import { phone } from "../src/install.js";
import { pageOf } from "../src/notices/model.js";

it.each([
  ["Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X)", 5, "iphone"],
  ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 5, "iphone"],
  ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 0, "other"],
  ["Mozilla/5.0 (Linux; Android 16; Pixel 9)", 5, "android"],
])("knows %s", (agent, touch, expected) => {
  expect(phone(agent, touch)).toBe(expected);
});

it.each([
  ["/trips/0199-a", "/trips/0199-a"],
  ["/invoices/0199-a", undefined],
  ["https://evil.example/trips/1", undefined],
  ["/trips/../x", undefined],
  [null, undefined],
])("opens %j at %j", (path, page) => {
  expect(pageOf(path)).toBe(page);
});
