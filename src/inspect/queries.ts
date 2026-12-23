import { can } from "@olliefms/sdk";
import { useQuery } from "@tanstack/react-query";
import { useApp, useMe } from "../context.js";
import { MINUTE } from "../time.js";

/** What to go through, what to sign before driving, and the words to sign. */
export function useInspection() {
  const { client } = useApp().session;
  return useQuery({
    queryKey: ["truck", "inspection"],
    enabled: can(useMe(), "me.inspectionForm"),
    refetchInterval: 5 * MINUTE,
    retry: false,
    queryFn: () => client.me.inspectionForm(),
  });
}

/** The last reports, to show at the roadside. */
export function useReports() {
  const { client } = useApp().session;
  return useQuery({
    queryKey: ["truck", "reports"],
    enabled: can(useMe(), "me.inspections"),
    staleTime: MINUTE,
    retry: false,
    queryFn: async () => (await client.me.inspections({ limit: 25 })).items,
  });
}
