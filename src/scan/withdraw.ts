import { OllieApiError, type OllieClient } from "@olliefms/sdk";
import { type Entry, outbox } from "../outbox.js";
import { plain } from "../problem.js";
import { say } from "../shell/said.js";
import { undo } from "../truck/record.js";

/**
 * Gives up an entry. A receipt whose photos never got there is already with the office, and goes there too:
 * left behind, it would be paid beside the one scanned in its place. Says what stood in the way.
 * With `regardless` it goes from the phone even where the office keeps the receipt, and the driver is told.
 */
export async function withdraw(
  client: OllieClient,
  entry: Entry,
  regardless = false,
): Promise<string | undefined> {
  const { what, id } = entry;
  let left = false;
  if (what.kind === "paper" && what.receipt && what.expense) {
    try {
      await client.expenses.delete(what.expense);
    } catch (e) {
      if (!(e instanceof OllieApiError)) return plain(e);
      // Nothing can be deleted there while the company has receipts switched off.
      left = e.code === "feature-off" && regardless;
      if (e.status !== 404 && !left) return plain(e);
    }
  }
  if (what.kind === "hook" || what.kind === "drop") return void (await undo(entry));
  if (!(await outbox.takeBack(id))) return "It's being sent now.";
  if (left) say("The office still has this receipt");
}
