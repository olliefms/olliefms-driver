import { OllieApiError, OllieAuthError } from "@olliefms/sdk";
import {
  MutationCache,
  QueryCache,
  QueryClient,
  QueryClientProvider,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from "react";
import { BrowserRouter, Route, Routes, useLocation } from "react-router";
import type { Me } from "./auth/session.js";
import { closedNow, onClosed, useClosed } from "./closed.js";
import { NOBODY, rememberCompany, useCompany } from "./company.js";
import { AppContext, type App as Install, MeContext, useApp } from "./context.js";
import { EnterHours } from "./hours/EnterHours.js";
import { HoursPage } from "./hours/HoursPage.js";
import { InspectForm } from "./inspect/InspectForm.js";
import { ReportPage, Reports } from "./inspect/Reports.js";
import { bringBack, keepCopy } from "./kept.js";
import { Alerts, OpenAlert, useOpened } from "./notices/Alerts.js";
import { AskForAlerts, PutOnPhone, useAsksForAlerts } from "./notices/AskForAlerts.js";
import { useAlertsLive } from "./notices/queries.js";
import { outbox } from "./outbox.js";
import { About } from "./pages/About.js";
import { License } from "./pages/License.js";
import { More } from "./pages/More.js";
import { NotADriver, Notice, SignedOut } from "./pages/SignedOut.js";
import { Unsent } from "./pages/Unsent.js";
import { Away } from "./pay/Away.js";
import { BonusPage } from "./pay/Bonuses.js";
import { Pay } from "./pay/Pay.js";
import { ReceiptPage } from "./pay/ReceiptPage.js";
import { Statement } from "./pay/Statement.js";
import { tell } from "./problem.js";
import { PaperPage } from "./scan/PaperPage.js";
import { Scan } from "./scan/Scan.js";
import { sendEntry } from "./send.js";
import { Plain, Shell } from "./shell/Shell.js";
import { UpdateNotice } from "./shell/UpdateNotice.js";
import { setCompanyColors } from "./theme/apply.js";
import { colorsOf } from "./theme/company.js";
import { MINUTE, setHere } from "./time.js";
import { Changed } from "./trips/Changed.js";
import { Delayed } from "./trips/Delayed.js";
import { Past } from "./trips/Past.js";
import { StopPage } from "./trips/StopPage.js";
import { StopTime } from "./trips/StopTime.js";
import { TipForm } from "./trips/TipForm.js";
import { Home, TripPage } from "./trips/TripPage.js";
import { useKeptBook } from "./truck/book.js";
import { DefectForm } from "./truck/DefectForm.js";
import { HookPage } from "./truck/HookPage.js";
import { LeasePage, PermitBook, PermitPage } from "./truck/PermitBook.js";
import { TruckPage } from "./truck/TruckPage.js";

const overBecause = (e: unknown) =>
  (e instanceof OllieAuthError && e.signedOut) || (e instanceof OllieApiError && e.status === 401);

function Pages({ signInProblem }: { signInProblem?: string }) {
  const { config, session, theme } = useApp();
  const signedIn = useSyncExternalStore(session.onChange, session.signedIn);
  const [ended, setEnded] = useState(false);
  const location = useLocation();
  const here = location.pathname + location.search + location.hash;
  const closed = useClosed();
  const queries = useQueryClient();
  const me = useQuery({
    queryKey: ["me"],
    enabled: signedIn,
    queryFn: () => session.readMe(),
    retry: false, // the SDK has already tried again
    // Coming into view asks too.
    refetchInterval: closed ? 15 * MINUTE : false,
  });
  const { refetch } = me;
  useEffect(() => {
    if (!closed) return;
    const ask = () => void refetch();
    addEventListener("online", ask);
    return () => removeEventListener("online", ask);
  }, [closed, refetch]);
  // Open again: what failed meanwhile is read anew.
  useEffect(
    () =>
      onClosed(() => {
        if (!closedNow())
          void queries.invalidateQueries({ predicate: ({ queryKey }) => queryKey[0] !== "me" });
      }),
    [queries],
  );
  const over = signedIn && overBecause(me.error);
  useEffect(() => {
    if (!over) return;
    setEnded(true);
    session.forget(true);
  }, [over, session]);

  // Opens at once as the person it last knew, with signal or not. The server still checks every request.
  const who: Me | undefined = signedIn && !over ? (me.data ?? session.lastMe()) : undefined;
  const told = useCompany();
  // An older server says nothing of it.
  const colors = (who ? colorsOf(who.brand) : told !== NOBODY && told?.colors) || null;
  useLayoutEffect(() => setCompanyColors(theme, colors));

  const brand = who?.brand;
  useEffect(() => {
    if (brand) rememberCompany(config.server, brand);
  }, [brand, config.server]);

  const about = location.pathname === "/about";
  if (!signedIn || over)
    return about ? <About /> : <SignedOut returnTo={here} ended={ended || over} problem={signInProblem} />;

  if (about && !who?.driverProfileId) return <About />;
  if (!who)
    return me.error ? (
      <Notice title={closed ? `Account ${closed}` : "No signal"}>
        <p>{me.error.message}</p>
        <button type="button" className="button go" onClick={() => me.refetch()}>
          Try again
        </button>
      </Notice>
    ) : (
      <Notice title="Opening…" />
    );
  if (!who.driverProfileId) return <NotADriver me={who} />;
  return <SignedIn me={who} about={about} />;
}

function SignedIn({ me, about }: { me: Me; about: boolean }) {
  const { session } = useApp();
  const queries = useQueryClient();
  useEffect(() => keepCopy(queries, session.signInId), [queries, session]);
  useEffect(() => {
    const client = session.clientNow();
    void outbox.open(me.id, (entry, pages) => sendEntry(client, queries, entry, pages));
    return () => void outbox.open(null);
  }, [me.id, session, queries]);
  useAlertsLive(me);
  useOpened();
  useKeptBook(me);
  const asks = useAsksForAlerts(me);
  // Set before anything below shows a time, and all of it anew when the person chooses another zone.
  const zone = me.preferences?.timeZone ?? null;
  setHere(zone);
  // Inside, so that sending goes on while it is read.
  if (about) return <About />;
  if (asks.state === "wait") return <Notice title="Opening…" />;
  if (asks.state === "install") return <PutOnPhone close={asks.close} />;
  if (asks.state === "ask") return <AskForAlerts me={me} publicKey={asks.key} close={asks.close} />;
  return (
    <MeContext value={me} key={zone}>
      <Shell>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/trips/past" element={<Past />} />
          <Route path="/trips/:trip" element={<TripPage />} />
          <Route path="/trips/:trip/changes" element={<Changed />} />
          <Route path="/trips/:trip/stops/:stop" element={<StopPage />} />
          <Route path="/trips/:trip/stops/:stop/delayed" element={<Delayed />} />
          <Route path="/trips/:trip/stops/:stop/tip" element={<TipForm />} />
          <Route path="/trips/:trip/stops/:stop/arrival" element={<StopTime field="actualArrival" />} />
          <Route path="/trips/:trip/stops/:stop/departure" element={<StopTime field="actualDeparture" />} />
          <Route path="/truck" element={<TruckPage />} />
          <Route path="/truck/hook" element={<HookPage />} />
          <Route path="/truck/defect" element={<DefectForm />} />
          <Route path="/truck/inspect" element={<InspectForm />} />
          <Route path="/truck/inspections" element={<Reports />} />
          <Route path="/truck/inspections/:report" element={<ReportPage />} />
          <Route path="/truck/permits" element={<PermitBook />} />
          <Route path="/truck/permits/lease" element={<LeasePage />} />
          <Route path="/truck/permits/:permit" element={<PermitPage />} />
          <Route path="/hours" element={<HoursPage />} />
          <Route path="/hours/enter" element={<EnterHours />} />
          <Route path="/scan" element={<Scan />} />
          <Route path="/papers/:paper" element={<PaperPage />} />
          <Route path="/pay" element={<Pay />} />
          <Route path="/pay/away" element={<Away />} />
          <Route path="/pay/bonuses" element={<BonusPage />} />
          <Route path="/pay/statements/:statement" element={<Statement />} />
          <Route path="/pay/receipts/:receipt" element={<ReceiptPage />} />
          <Route path="/alerts" element={<Alerts />} />
          <Route path="/open" element={<OpenAlert />} />
          <Route path="/unsent" element={<Unsent />} />
          <Route path="/license" element={<License />} />
          <Route path="/more" element={<More />} />
          <Route path="*" element={<Plain title="Page not found" />} />
        </Routes>
      </Shell>
    </MeContext>
  );
}

export function App(props: {
  app: Install;
  /** What to show until the server answers, from when it last did. */
  kept?: Parameters<typeof bringBack>[1];
  /** The same, where the phone was slow to say. */
  late?: Promise<Parameters<typeof bringBack>[1]>;
  signInProblem?: string;
}) {
  const { app, kept = [], late, signInProblem } = props;
  const [queries] = useState(() => {
    const made = new QueryClient({
      defaultOptions: {
        queries: {
          staleTime: 15_000,
          networkMode: "always",
          retry: (failures) => failures < 3 && !closedNow(),
        },
      },
      queryCache: new QueryCache({ onError: tell }),
      // Switched off since this phone last asked what is on.
      mutationCache: new MutationCache({
        onError: (e) => {
          if (e instanceof OllieApiError && e.code === "feature-off")
            void made.invalidateQueries({ queryKey: ["me"] });
        },
      }),
    });
    bringBack(made, kept);
    return made;
  });
  useEffect(() => {
    const mine = app.session.signInId();
    void late?.then((rows) => {
      if (app.session.signInId() === mine) bringBack(queries, rows);
    });
  }, [app, late, queries]);
  // What was read as one person must not be there for the next.
  useEffect(
    () =>
      app.session.onChange(() => {
        if (!app.session.signedIn()) queries.clear();
      }),
    [app, queries],
  );
  return (
    <AppContext value={app}>
      <QueryClientProvider client={queries}>
        <BrowserRouter>
          <Pages {...(signInProblem ? { signInProblem } : {})} />
        </BrowserRouter>
        <UpdateNotice />
      </QueryClientProvider>
    </AppContext>
  );
}
