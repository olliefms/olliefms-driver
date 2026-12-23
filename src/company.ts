import { useQuery } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { useApp } from "./context.js";

/** The company as the server's sign-in page shows it, which the server tells anyone. */
export interface Company {
  name: string;
  color?: string;
  logo?: string;
}

const KEY = "olliefms-driver.company";
/** The page doesn't wait longer than this to say whose it is. */
const PATIENCE = 2_000;
const HEX = /^#[0-9a-f]{6}$/i;
const LOGO = /^\/brand\/logo\/[0-9a-f]{64}\.(png|jpg|webp)$/;

/** Reads the server's answer. Null when the company has no name yet, or the answer is something else. */
export function companyOf(answer: unknown, server: string): Company | null {
  const brand = (answer as { brand?: Record<string, unknown> | null } | null)?.brand;
  if (typeof brand?.name !== "string" || !brand.name.trim()) return null;
  const { name, mainColor, logoUrl } = brand;
  return {
    name,
    ...(typeof mainColor === "string" && HEX.test(mainColor) && { color: mainColor }),
    ...(typeof logoUrl === "string" && LOGO.test(logoUrl) && { logo: server + logoUrl }),
  };
}

/** What this phone was told last, for opening at once in the company's dress, and with no signal. */
function kept(server: string): Company | null | undefined {
  try {
    const { from, answer } = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return from === server ? companyOf(answer, server) : undefined;
  } catch {
    return undefined;
  }
}

/** No company has this address, which a server for many says with an empty 404. */
export const NOBODY = "nobody";

/** Not through the SDK: that empty answer is what counts, and it comes before anybody is signed in. */
export async function askCompany(server: string): Promise<Company | typeof NOBODY | null> {
  try {
    const res = await fetch(`${server}/v1/brand`, { signal: AbortSignal.timeout(PATIENCE) });
    if (res.status === 404 && !(await res.text())) {
      localStorage.removeItem(KEY);
      return NOBODY;
    }
    // A server from before it could say asks for a sign-in.
    if (!res.ok) throw new Error(`${res.status}`);
    const answer = await res.json();
    try {
      localStorage.setItem(KEY, JSON.stringify({ from: server, answer }));
    } catch {
      // No room. It is asked again next time.
    }
    return companyOf(answer, server);
  } catch {
    return kept(server) ?? null;
  }
}

/** The company to show where nobody is signed in. Undefined until that is known. */
export function useCompany(): Company | typeof NOBODY | null | undefined {
  const { config, session } = useApp();
  const signedIn = useSyncExternalStore(session.onChange, session.signedIn);
  const { data } = useQuery({
    queryKey: ["company", config.server],
    queryFn: () => askCompany(config.server),
    enabled: !signedIn,
    placeholderData: () => kept(config.server),
  });
  return signedIn ? (data ?? null) : data;
}
