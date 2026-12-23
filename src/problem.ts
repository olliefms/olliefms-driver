import { OllieApiError, OllieAuthError, OllieNetworkError, OllieTimeoutError } from "@olliefms/sdk";
import { becauseClosed, closedNow } from "./closed.js";

const part = (name: string) =>
  name
    .replace(/Ids?$/, "")
    .replace(/([a-z])([A-Z0-9])/g, "$1 $2")
    .toLowerCase();
/** "lines.1.truckId" as "line 2, truck". */
export function where(path: string): string {
  const parts: string[] = [];
  for (const name of path.split(".").filter(Boolean)) {
    const last = parts.at(-1);
    if (/^\d+$/.test(name) && last) parts[parts.length - 1] = `${last.replace(/s$/, "")} ${Number(name) + 1}`;
    else parts.push(part(name));
  }
  return parts.join(", ");
}

/**
 * Says what went wrong as a person is told it. The SDK's own words begin with the call's name and
 * the answer's number, which are for whoever reads a log.
 */
export function plain(e: unknown, otherwise = "Something went wrong."): string {
  if (e instanceof OllieApiError) {
    if (e.code === "insufficient_scope") return "You don't have access. Ask your administrator.";
    // A title only names the kind of answer, which for a fault of the server's own says nothing.
    const said = e.detail ?? (e.status < 500 ? e.title : undefined);
    // The server says what is wrong once for the whole request, and again for each field. The
    // fields count where the whole is only told that some are wrong.
    const fields = [
      ...new Set(e.fields.map(({ path, message }) => (path ? `${where(path)}: ${message}` : message))),
    ].join("; ");
    if (fields && (!said || /fields? (is|are) invalid/i.test(said))) return `Check your entries. ${fields}`;
    if (said) return /[.!?]$/.test(said) ? said : `${said}.`;
    return e.status >= 500 ? "Server error. Try again in a moment." : otherwise;
  }
  const closed = closedNow();
  // Renewing a sign-in fails with an error of its own.
  if (closed && (becauseClosed(e) || (e instanceof OllieAuthError && !e.signedOut)))
    return `Your company's account is ${closed}.`;
  if (e instanceof OllieNetworkError) return "Can't reach the server. Check your connection.";
  if (e instanceof OllieTimeoutError) return "The server took too long to respond.";
  return e instanceof Error ? e.message : otherwise;
}

/** Puts that in place of the error's own words, for every page that shows them. */
export const tell = (e: Error): void => {
  e.message = plain(e);
};
