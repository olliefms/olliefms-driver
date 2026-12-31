import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { useApp, useEntries, useMe, useTitle } from "../context.js";
import { can, whyNot } from "../may.js";
import { Plain } from "../shell/Shell.js";
import { DAY, dayOf, days } from "../time.js";
import { money } from "../ui/money.js";
import { tally, useAway, yearOf } from "./away.js";
import { anyOf, inShort, useBonuses } from "./bonus.js";
import { categoryOf, dated, period, verdict } from "./model.js";

export function Pay() {
  useTitle("Pay");
  const me = useMe();
  const [asked, ask] = useSearchParams();
  const tabs = [
    ...(can(me, "settlements.list") ? [["statements", "Statements"]] : []),
    ...(can(me, "expenses.list") ? [["receipts", "Receipts"]] : []),
  ] as [string, string][];
  // It goes by the address, for an alert that leads here and for the way back. A press shows at once, and the
  // address follows.
  const to = asked.get("show");
  const [chosen, setChosen] = useState(to);
  useEffect(() => setChosen(to), [to]);
  const show = chosen ?? tabs[0]?.[0];
  if (show === "receipts" && !can(me, "expenses.list"))
    return <Plain title={whyNot(me, "expenses.list", "You can't open this")} />;
  if (!tabs.some(([value]) => value === show))
    return <Plain title={whyNot(me, "settlements.list", "You can't open this")} />;
  return (
    <>
      <h1>Pay</h1>
      {tabs.length > 1 && (
        <fieldset className="chips two" aria-label="Show">
          {tabs.map(([value, label]) => (
            <label key={value}>
              <input
                type="radio"
                name="show"
                checked={show === value}
                onChange={() => {
                  setChosen(value);
                  ask({ show: value }, { replace: true });
                }}
              />
              <span>{label}</span>
            </label>
          ))}
        </fieldset>
      )}
      {show === "statements" && <Statements />}
      {show === "receipts" && <Receipts />}
    </>
  );
}

function Statements() {
  const { client } = useApp().session;
  const { data, error } = useQuery({
    queryKey: ["statements", "list"],
    queryFn: async () => (await client.settlements.list({ limit: 52 })).items,
  });
  const { data: years, isLoading, errorUpdateCount } = useAway();
  const bonuses = useBonuses();
  // Also while it is asked again.
  const unread = !years && errorUpdateCount > 0;
  const unreadBonuses = !bonuses.data && bonuses.errorUpdateCount > 0;
  const away = years && yearOf(years);
  if (error && !data) return <p className="card">{error.message}</p>;
  if (!data || (isLoading && !unread) || (bonuses.isLoading && !unreadBonuses))
    return <p className="dim">Loading…</p>;
  return (
    <>
      {(unreadBonuses || (bonuses.data && anyOf(bonuses.data))) && (
        <section className="card list" aria-label="Bonuses">
          <Link className="row" to="/pay/bonuses">
            <b>Bonuses</b>
            {bonuses.data && <span>{inShort(bonuses.data)}</span>}
          </Link>
        </section>
      )}
      {(away || unread) && (
        <section className="card list" aria-label="Days away">
          <Link className="row" to="/pay/away">
            <b>Days away</b>
            {away && (
              <span>
                {days(tally(away.days).away)} in {away.year}
              </span>
            )}
          </Link>
        </section>
      )}
      <section className="card list" aria-label="Statements">
        {data.length === 0 && <p>None yet. You'll get an alert when one is approved.</p>}
        {data.map((one) => (
          <Link key={one.id} className="row" to={`/pay/statements/${one.id}`}>
            <span>
              <b>{period(one)}</b>
              <small>
                {one.payment ? `Paid ${dated(one.payment.paidOn)}` : `Pay day ${dated(one.payDate)}`}
              </small>
            </span>
            <span>{money(one.netPay)}</span>
          </Link>
        ))}
      </section>
    </>
  );
}

const BACK = 120;

function Receipts() {
  const { client } = useApp().session;
  const waiting = useEntries().filter(({ what }) => what.kind === "paper" && (what.receipt || what.again));
  const { data, error } = useQuery({
    queryKey: ["receipts", "list"],
    queryFn: async () => {
      const all = [];
      for await (const one of client.expenses.listAll({ from: dayOf(Date.now() - BACK * DAY), limit: 100 }))
        all.push(one);
      return all.reverse();
    },
  });
  // One whose photos are still on their way shows once, as waiting.
  const here = data?.filter(
    ({ id }) => !waiting.some(({ what }) => what.kind === "paper" && what.expense === id),
  );
  return (
    <section className="card list" aria-label="Receipts">
      {waiting.map(({ id, what, problem }) => (
        <Link key={id} className="row" to="/unsent">
          <b>
            {what.kind === "paper" && what.label}
            {what.kind === "paper" && what.receipt && `, ${money(what.receipt.amount)}`}
          </b>
          <span className="warn">{problem ? "Not accepted" : "Waiting to send"}</span>
        </Link>
      ))}
      {here?.map((one) => {
        const { says, tone } = verdict(one);
        return (
          <Link key={one.id} className="row" to={`/pay/receipts/${one.id}`}>
            <span>
              <b>
                {categoryOf(one)}, {money(one.amount)}
              </b>
              <small>{[one.vendor, dated(one.incurredOn)].filter(Boolean).join(", ")}</small>
            </span>
            <span className={{ good: "good", watch: "warn", plain: "" }[tone]}>{says}</span>
          </Link>
        );
      })}
      {here?.length === 0 && !waiting.length && <p>None yet. Scan a receipt to send it.</p>}
      {!data && (error ? <p>{error.message}</p> : <p className="dim">Loading…</p>)}
    </section>
  );
}
