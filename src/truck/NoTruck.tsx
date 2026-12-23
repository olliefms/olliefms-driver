import { can } from "@olliefms/sdk";
import { useMe } from "../context.js";
import { Plain } from "../shell/Shell.js";

/** In place of a page about the truck while it isn't known which that is. */
export function NoTruck({ error }: { error: Error | null }) {
  const may = can(useMe(), "me.equipment");
  if (may && !error) return <p className="dim">Loading…</p>;
  return (
    <Plain title="Can't open your truck">
      <p>{error?.message ?? "You don't have access. Ask your administrator."}</p>
    </Plain>
  );
}
