/** What whoever runs this install has set, read from `/config.json` when the app starts. */
export interface AppConfig {
  /** The OllieFMS server's address, without a trailing slash. */
  server: string;
  /** The client id the app is registered under at the authorization server. */
  clientId: string;
  /** The address of a theme's `theme.json` on this host. The built-in theme when absent. */
  theme?: string;
  /** Scopes to ask for at sign-in. What a driver uses when absent. */
  scope?: string;
  /** The office app's address, for whoever opened the wrong one. No link when absent. */
  officeApp?: string;
  /** What is wrong with a setting that the app can do without. */
  problem?: string;
  /** Settings this version doesn't know. An older copy opened offline may meet a newer file. */
  unknown?: string[];
}

/** The host didn't answer: likely to pass, unlike a wrong setting. */
export class HostUnreachable extends Error {}

const KEYS = ["server", "clientId", "theme", "scope", "officeApp"];
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\]|.+\.localhost)$/;

const NO_COMPANY = /^https?:\/\/\./;

/** Checks a setting that is a web address. */
function address(name: string, value: string): string {
  if (/[{}]/.test(value))
    throw new Error(`config.json: the web server has to fill in ${value}, as the Caddyfile does`);
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`config.json: "${name}" is not a web address: ${value}`);
  }
  if (url.protocol !== "https:" && !(url.protocol === "http:" && LOCAL.test(url.hostname)))
    throw new Error(`config.json: "${name}" must start with https:// (http:// works for localhost only)`);
  if (url.search || url.hash || url.username || url.password)
    throw new Error(`config.json: "${name}" must be a plain address, with nothing after the path`);
  return url.href;
}

/** Checks a parsed config.json. Throws an Error a person setting up the app can act on. */
export function parseConfig(raw: unknown, origin: string): AppConfig {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw))
    throw new Error("config.json must hold one object");
  const given = raw as Record<string, unknown>;
  for (const key of KEYS)
    if (given[key] !== undefined && typeof given[key] !== "string")
      throw new Error(`config.json: "${key}" must be text`);
  const { server, clientId, theme, scope, officeApp } = given as Partial<Record<string, string>>;

  // The host fills in {tenant} from the app's own address, and leaves nothing where that has no company in it.
  if (server && NO_COMPANY.test(server))
    throw new Error(`No company goes with this address: ${new URL(origin).host}`);
  const config: AppConfig = {
    server: address("server", server || origin).replace(/\/+$/, ""),
    clientId: clientId || "olliefms-driver",
  };
  if (theme) {
    if (new URL(theme, origin).origin !== origin)
      throw new Error(`config.json: "theme" must be on the app's own address`);
    config.theme = new URL(theme, origin).href;
  }
  if (scope) config.scope = scope;
  // Only a link, which is no reason to keep a driver out.
  if (officeApp && !NO_COMPANY.test(officeApp))
    try {
      config.officeApp = address("officeApp", officeApp);
    } catch (e) {
      config.problem = (e as Error).message;
    }
  const unknown = Object.keys(given).filter((key) => !KEYS.includes(key));
  if (unknown.length) config.unknown = unknown;
  return config;
}

/** Reads a JSON file from the app's own host. A host that answers every path with a page is told apart. */
export async function readJson(url: string, name: string): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(url, { cache: "no-cache" });
  } catch {
    throw new HostUnreachable(`${name} could not be reached`);
  }
  if (res.status >= 500) throw new HostUnreachable(`${name} could not be read (${res.status})`);
  if (!res.ok) throw new Error(`${name} could not be read (${res.status})`);
  try {
    return await res.json();
  } catch {
    throw new Error(`${name} is missing or is not valid JSON`);
  }
}

export async function loadConfig(): Promise<AppConfig> {
  return parseConfig(await readJson("/config.json", "config.json"), location.origin);
}
