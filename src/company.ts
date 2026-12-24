import { useQuery } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { closedBy, setClosed } from "./closed.js";
import { useApp } from "./context.js";
import { type CompanyColors, colorsOf } from "./theme/company.js";

/** The company as the server's sign-in page shows it, which the server tells anyone. */
export interface Company {
  name: string;
  colors?: CompanyColors;
  logo?: string;
}

const KEY = "olliefms-driver.company";
/** An answer is worth having for the next time too, however slow the signal. */
const LONGEST = 15_000;
const LOGO = /^\/brand\/logo\/[0-9a-f]{64}\.(png|jpg|webp)$/;

/** Reads the server's answer. Null when the company has no name yet, or the answer is something else. */
export function companyOf(answer: unknown, server: string): Company | null {
  const brand = (answer as { brand?: Record<string, unknown> | null } | null)?.brand;
  if (typeof brand?.name !== "string" || !brand.name.trim()) return null;
  const { name, logoUrl } = brand;
  const colors = colorsOf(brand);
  return {
    name,
    ...(colors && { colors }),
    ...(typeof logoUrl === "string" && LOGO.test(logoUrl) && { logo: server + logoUrl }),
  };
}

/** What this phone was told last, for opening at once in the company's dress, and with no signal. */
export function kept(server: string): Company | null | undefined {
  try {
    const { from, answer } = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return from === server ? companyOf(answer, server) : undefined;
  } catch {
    return undefined;
  }
}

/** Keeps it for the page before the next sign-in, also where this phone was signed in before it could be asked. */
export function rememberCompany(server: string, brand: unknown) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ from: server, answer: { brand } }));
  } catch {
    // No room. It is asked again next time.
  }
}

/** No company has this address, which a server for many says with an empty 404. */
export const NOBODY = "nobody";

/** Not through the SDK: that empty answer is what counts, and it comes before anybody is signed in. */
export async function askCompany(server: string): Promise<Company | typeof NOBODY | null> {
  try {
    const res = await fetch(`${server}/v1/brand`, {
      signal: AbortSignal.timeout(LONGEST),
      cache: "no-store",
    });
    const why = await closedBy(res);
    if (why || res.ok || res.status === 404) setClosed(why);
    if (res.status === 404 && !(await res.text())) {
      localStorage.removeItem(KEY);
      return NOBODY;
    }
    // A server from before it could say asks for a sign-in.
    if (!res.ok) throw new Error(`${res.status}`);
    const answer = await res.json();
    rememberCompany(server, answer?.brand ?? null);
    return companyOf(answer, server);
  } catch {
    return kept(server) ?? null;
  }
}

/** The company to show outside the menu. Undefined until that is known. */
export function useCompany(): Company | typeof NOBODY | null | undefined {
  const { config, session } = useApp();
  const signedIn = useSyncExternalStore(session.onChange, session.signedIn);
  const { data } = useQuery({
    queryKey: ["company", config.server],
    queryFn: () => askCompany(config.server),
    enabled: !signedIn,
    placeholderData: () => kept(config.server),
  });
  if (!signedIn) return data;
  const { brand } = session.lastMe() ?? {};
  return companyOf({ brand }, config.server) ?? data ?? null;
}
