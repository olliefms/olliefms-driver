import { OllieApiError, type OllieClient } from "@olliefms/sdk";
import { type Entry, outbox } from "../outbox.js";
import { plain } from "../problem.js";
import { undo } from "../truck/record.js";

/**
 * Gives up an entry. A receipt whose photos never got there is already with the office, and goes there too:
 * left behind, it would be paid beside the one scanned in its place. Says what stood in the way.
 */
export async function withdraw(client: OllieClient, entry: Entry): Promise<string | undefined> {
  const { what, id } = entry;
  if (what.kind === "paper" && what.receipt && what.expense) {
    try {
      await client.expenses.delete(what.expense);
    } catch (e) {
      // Where the company takes no receipts any more, none is paid.
      const gone = e instanceof OllieApiError && (e.status === 404 || e.code === "feature-off");
      if (!gone) return plain(e);
    }
  }
  if (what.kind === "hook" || what.kind === "drop") return void (await undo(entry));
  return (await outbox.takeBack(id)) ? undefined : "It's being sent now.";
}
