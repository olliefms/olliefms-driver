import { OllieApiError, OllieNetworkError } from "@olliefms/sdk";
import { describe, expect, it } from "vitest";
import { plain, tell, where } from "../src/problem.js";

const refusal = (body: object, status = 409) => new OllieApiError("loads.update", status, body);

describe("what a person is told", () => {
  it("is the server's sentence, without the call's name or the number", () => {
    expect(plain(refusal({ detail: "The books are closed through 2026-09-30" }))).toBe(
      "The books are closed through 2026-09-30.",
    );
    const e = refusal({ detail: "Taken.", errors: [{ path: "number", message: "Taken" }] });
    tell(e);
    expect(e.message).toBe("Taken.");
    // Told twice, as a read and the change that caused it both do.
    tell(e);
    expect(e.message).toBe("Taken.");
  });
  it("names the fields only where the sentence doesn't", () => {
    const errors = [{ path: "dueOn", message: "is before the bill" }];
    expect(plain(refusal({ detail: "One or more fields are invalid", errors }, 400))).toBe(
      "Check your entries. due on: is before the bill",
    );
  });
  it("says which line and box is meant, not what the program calls it", () => {
    expect(where("lines.1.truckId")).toBe("line 2, truck");
    expect(where("format.columns")).toBe("format, columns");
  });
  it("doesn't name a scope", () => {
    const e = refusal(
      {
        type: "https://olliefms.org/problems/insufficient_scope",
        detail: "Requires scope accounting:write",
      },
      403,
    );
    expect(plain(e)).toContain("don't have access");
  });
  it("has words where the server had none", () => {
    expect(plain(refusal({ title: "Internal Server Error" }, 500))).toContain("Server error");
    expect(plain(refusal({}, 502))).toContain("Try again");
    expect(plain(new OllieNetworkError("loads.list", { cause: undefined }))).toContain("Can't reach");
    expect(plain("odd")).toBe("Something went wrong.");
  });
});
