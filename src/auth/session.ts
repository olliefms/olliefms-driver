import {
  completeAuthorization,
  createAuthorizationRequest,
  createClient,
  discoverServer,
  OllieAuthError,
  type OllieClient,
  type Result,
  refreshingToken,
  signOut,
  type TokenSet,
  type TokenStore,
} from "@olliefms/sdk";
import {
  closedIn,
  closedNow,
  isSuspended,
  noticing,
  setClosed,
  unlessClosed,
  unlessSuspended,
} from "../closed.js";
import type { AppConfig } from "../config.js";
import { forgetInspection } from "../inspect/draft.js";
import { forgetKept } from "../kept.js";
import { ASKED_KEY, clearShown, dropPush, NOTED_KEY, PUSH_KEY } from "../notices/push.js";
import { outbox } from "../outbox.js";
import { clearDraft } from "../scan/draft.js";

export type Me = Result<"me.get">;

export const CALLBACK_PATH = "/callback";
/** Where the server's pages send somebody who has just chosen to sign in: it starts at once. */
export const startsSignIn = (path: string) => /^\/sign-in\/*$/.test(path);
/** What the app asks for at sign-in: a driver's own things. An owner who drives doesn't carry the office around. */
const WANTED = [
  "me:read",
  "me:write",
  "notifications:read",
  "notifications:write",
  "trips:read:self",
  "stops:read:self",
  "stops:write:self",
  "check-calls:read:self",
  "check-calls:write:self",
  "positions:read:self",
  "loads:read:self",
  "blobs:read:self",
  "blobs:write:self",
  "expenses:read:self",
  "expenses:write:self",
  "driver-settlements:read:self",
  "assets:write:self",
  "maintenance:read:self",
  "maintenance:write:self",
  "hos:read:self",
  "hos:write:self",
  "scale-tickets:read:self",
  "scale-tickets:write:self",
];

/** Those of them that this server knows, by the names it gives them. An older one refuses what it doesn't. */
export const asked = (offered: string[]): string =>
  [
    "openid",
    "offline_access",
    ...offered.filter((name) => WANTED.some((scope) => name === scope || name.endsWith(`:${scope}`))),
  ].join(" ");

/** Keeps the sign-in in localStorage, so every tab of this app shares it, and one signing out signs all out. */
export function browserTokenStore(key: string): TokenStore {
  return {
    get: () => {
      const kept = localStorage.getItem(key);
      if (!kept) return null;
      try {
        return JSON.parse(kept) as TokenSet;
      } catch {
        return null;
      }
    },
    set: (tokens) => localStorage.setItem(key, JSON.stringify(tokens)),
    clear: () => localStorage.removeItem(key),
  };
}

/** Whose tokens these are, as the server that made them names that person. */
export function subjectOf(tokens: TokenSet | null | undefined): string | undefined {
  try {
    const [, claims = ""] = (tokens?.id_token ?? "").split(".");
    const { iss, sub } = JSON.parse(atob(claims.replaceAll("-", "+").replaceAll("_", "/")));
    return typeof sub === "string" && sub ? `${iss} ${sub}` : undefined;
  } catch {
    return undefined;
  }
}

/** Only a path of this app: never another site, whatever was stored. */
export function safePath(path: unknown): string {
  if (typeof path !== "string" || !URL.canParse(path, location.origin)) return "/";
  const url = new URL(path, location.origin);
  if (!path.startsWith("/") || url.origin !== location.origin) return "/";
  if (url.pathname === CALLBACK_PATH || startsSignIn(url.pathname)) return "/";
  return url.pathname + url.search + url.hash;
}

/** The server couldn't be told, so nothing was signed out. */
export class SignOutUnfinished extends Error {}

export interface Session {
  client: OllieClient;
  /** A client that stops working when this sign-in ends, and never goes on as whoever signs in next. */
  clientNow(): OllieClient;
  signedIn(): boolean;
  /** Tells one sign-in from the next. Renewing the tokens doesn't change it. */
  signInId(): string | null;
  /** Goes to the sign-in page, to come back to `returnTo`. */
  signIn(returnTo: string): Promise<void>;
  /** Finishes a sign-in on the callback page and says where to go next. */
  finishSignIn(): Promise<string>;
  /** Signs out of every tab here, and of the server. Throws SignOutUnfinished, still signed in, when it can't. */
  signOut(): Promise<void>;
  /** Forgets a sign-in here without telling the server. One that ended by itself may be back soon. */
  forget(ended?: boolean): void;
  /** Reads who is signed in, and keeps it for opening without a connection. */
  readMe(): Promise<Me>;
  /** Who was signed in when the server last answered. */
  lastMe(): Me | undefined;
  /** Calls back when a tab signs in or out. */
  onChange(listener: () => void): () => void;
}

export function createSession(config: AppConfig): Session {
  // Kept by versions before the server told what changed on a trip.
  for (const old of ["seen", "seen-by"]) localStorage.removeItem(`olliefms-driver.${old}`);
  const plainly = noticing((input, init) => fetch(input, init));
  const app = { server: config.server, clientId: config.clientId, fetch: plainly };
  const scope = `${config.clientId}@${config.server}`;
  const tokenKey = `olliefms-driver.tokens:${scope}`;
  const meKey = `olliefms-driver.me:${scope}`;
  // Which sign-in the tokens came from. They are renewed; this changes only when somebody signs in.
  const idKey = `olliefms-driver.sign-in-id:${scope}`;
  const requestKey = `olliefms-driver.sign-in:${scope}`;
  const store = browserTokenStore(tokenKey);
  const auth = refreshingToken({ ...app, store });
  // A browser keeps what the server allows it to, such as a photo of a receipt, past a sign-out.
  const unkept = unlessClosed(config.server, (input, init) => fetch(input, { ...init, cache: "no-store" }));
  const getToken = async () => {
    unlessSuspended();
    return auth.getToken();
  };
  const client = createClient({ baseUrl: config.server, auth: { ...auth, getToken }, fetch: unkept });
  const redirectUri = `${location.origin}${CALLBACK_PATH}`;
  const listeners = new Set<() => void>();
  const signedIn = () => localStorage.getItem(tokenKey) !== null;
  const signInId = () => localStorage.getItem(idKey);
  let was = signedIn();
  let current = signInId();
  const changed = () => {
    was = signedIn();
    current = signInId();
    for (const listener of listeners) listener();
  };
  /** Removes everything read by the person signed in. */
  const clear = () => {
    localStorage.removeItem(tokenKey);
    localStorage.removeItem(idKey);
    localStorage.removeItem(meKey);
  };

  addEventListener("storage", (e) => {
    // Another tab signed in anew: nothing read before it may stay on screen.
    if (e.key === idKey && was && e.newValue && e.newValue !== current) location.reload();
    else if ((e.key === tokenKey || e.key === null) && signedIn() !== was) changed();
  });
  // A page brought back by the Back button is as it was left, perhaps by someone else.
  addEventListener("pageshow", (e) => {
    if (e.persisted && (signedIn() !== was || signInId() !== current)) location.reload();
  });

  const session: Session = {
    client,
    clientNow() {
      const mine = signInId();
      const token = async () => {
        const found = await getToken();
        if (signInId() !== mine) throw new OllieAuthError("This sign-in has ended");
        return found;
      };
      return createClient({ baseUrl: config.server, auth: { ...auth, getToken: token }, fetch: unkept });
    },
    signedIn,
    signInId,
    async signIn(returnTo) {
      const scope = config.scope ?? asked((await discoverServer(config.server, plainly)).scopes ?? []);
      const request = await createAuthorizationRequest({ ...app, redirectUri, scope });
      sessionStorage.setItem(requestKey, JSON.stringify({ request, returnTo }));
      location.assign(request.url);
    },
    async finishSignIn() {
      const kept = sessionStorage.getItem(requestKey);
      sessionStorage.removeItem(requestKey);
      if (!kept) throw new OllieAuthError("This sign-in was already used or started in another tab");
      const { request, returnTo } = JSON.parse(kept);
      const tokens = await completeAuthorization({ ...app, request, callbackUrl: location.href });
      const before = await store.get();
      const same = subjectOf(tokens) !== undefined && subjectOf(tokens) === subjectOf(before);
      // The same person again goes on with what is kept here, and other tabs with what is typed there.
      if (!same || !signInId()) {
        clear();
        localStorage.setItem(idKey, crypto.randomUUID());
      }
      await store.set(tokens);
      if (before && !same) {
        // Somebody else took over: the alerts of the person before end here, whether or not the server answers next.
        localStorage.removeItem(PUSH_KEY);
        void dropPush();
        void clearShown();
      }
      was = true;
      current = signInId();
      return safePath(returnTo);
    },
    async signOut() {
      const who = this.lastMe()?.id;
      // The server signs out without asking only on a fresh ID token, which a renewal
      // brings. It also shows the server is there before anything is thrown away.
      try {
        auth.invalidate?.(await auth.getToken());
        await auth.getToken();
      } catch (e) {
        if (!(e instanceof OllieAuthError && e.signedOut)) throw new SignOutUnfinished();
      }
      // First, or the app coming into view turns them on again.
      localStorage.removeItem(PUSH_KEY);
      // While the server still knows who asks. This device may be somebody else's next.
      await dropPush(client);
      await clearShown();
      let next: string | undefined;
      try {
        next = await signOut({ ...app, store, postLogoutRedirectUri: `${location.origin}/` });
      } catch {
        // Renewed a moment ago, then lost. What is left to do is on the sign-in page.
      }
      clear();
      localStorage.removeItem(ASKED_KEY);
      localStorage.removeItem(NOTED_KEY);
      await outbox.clear(who);
      await clearDraft(who);
      forgetInspection(who);
      await forgetKept();
      location.assign(next ?? "/");
    },
    forget(ended = false) {
      const who = this.lastMe()?.id;
      clear();
      setClosed(null);
      void forgetKept();
      // One that ended by itself goes on with its alerts: they are still that driver's, until somebody else signs in.
      if (!ended) {
        localStorage.removeItem(PUSH_KEY);
        void dropPush();
        void clearShown();
        localStorage.removeItem(ASKED_KEY);
        localStorage.removeItem(NOTED_KEY);
        // Where it ended by itself, what waits is sent when the same person is back.
        void outbox.clear(who);
        void clearDraft(who);
        forgetInspection(who);
      }
      changed();
    },
    async readMe() {
      const id = signInId();
      if (closedNow() === "suspended" && (await isSuspended(config.server)) === false) setClosed(null);
      let me: Me;
      try {
        me = await client.me.get();
      } catch (e) {
        const last = this.lastMe();
        // An answer, not a failure: it is still that driver.
        if (closedNow() === "suspended" && last) return last;
        throw e;
      }
      setClosed(closedIn(me));
      // An answer that comes after a sign-out, or for the last person, is not kept.
      if (id && id === signInId()) localStorage.setItem(meKey, JSON.stringify({ id, me }));
      return me;
    },
    lastMe() {
      try {
        const kept = JSON.parse(localStorage.getItem(meKey) ?? "");
        return kept.id === signInId() ? (kept.me as Me) : undefined;
      } catch {
        return undefined;
      }
    },
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  // Before anything is sent. The server's next answer has the last word.
  setClosed(closedIn(session.lastMe()));
  return session;
}
