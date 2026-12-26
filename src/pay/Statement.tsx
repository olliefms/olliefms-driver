import { useQuery } from "@tanstack/react-query";
import { useParams } from "react-router";
import { useApp, useMe, useTitle } from "../context.js";
import { can, whyNot } from "../may.js";
import { Back, Plain } from "../shell/Shell.js";
import { money } from "../ui/money.js";
import { Pdf } from "../ui/Pdf.js";
import { dated, grouped, period, type Settlement, taxFree, wagesLeft } from "./model.js";

const METHOD = { ach: "ACH", check: "check", cash: "cash", card: "card", other: "other" };

export function Statement() {
  const { statement: id = "" } = useParams();
  const { client } = useApp().session;
  const me = useMe();
  const { data, error } = useQuery({
    queryKey: ["statements", "one", id],
    queryFn: () => client.settlements.get(id),
    retry: false,
  });
  useTitle("Statement");
  if (!can(me, "settlements.get"))
    return <Plain title={whyNot(me, "settlements.get", "You can't open this")} />;
  if (!data) return error ? <Plain title="Can't open this statement">{<p>{error.message}</p>}</Plain> : null;
  const { payment } = data;
  const left = wagesLeft(data);
  // Trips of drivers paid through this one stand among them, and aren't in it.
  const hired = data.lines.some(({ kind, driverId }) => kind === "trip_pay" && driverId !== data.driverId);
  return (
    <>
      <Back to="/pay" />
      <div>
        <h1>{money(data.netPay)}</h1>
        <p className="dim">
          {[
            data.number,
            period(data),
            payment
              ? `paid ${dated(payment.paidOn)} by ${METHOD[payment.method]}${payment.reference ? ` ${payment.reference}` : ""}`
              : `pay day ${dated(data.payDate)}`,
          ]
            .filter(Boolean)
            .join(", ")}
        </p>
      </div>
      {data.driverNotes && <p className="card notes">{data.driverNotes}</p>}
      {grouped(data.lines).map(({ name, lines }) => (
        <section key={name} className="card list" aria-label={name}>
          <h2>{name}</h2>
          {lines.map((line, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: an approved statement's lines never move
            <div key={i} className="row">
              <span>
                {line.description}
                <small>{dated(line.occurredOn)}</small>
              </span>
              <span className="amount">{line.amount === null ? "" : money(line.amount)}</span>
            </div>
          ))}
          {name === "Trips" && left !== undefined && (
            <div className="row">
              <b>{hired ? "Your own trip pay left, taxable" : "Trip pay left, taxable"}</b>
              <span className="amount">{money(left)}</span>
            </div>
          )}
        </section>
      ))}
      <Totals data={data} />
      <Pdf name={data.number ?? "statement"} read={() => client.settlements.pdf(data.id)} />
    </>
  );
}

function Totals({ data }: { data: Settlement }) {
  const rows: [string, number][] = [
    ["Earnings", data.earnings],
    ...(taxFree(data) ? [["Of that, tax-free per diem", taxFree(data)] as [string, number]] : []),
    ...(data.deductions ? [["Deductions", -Math.abs(data.deductions)] as [string, number]] : []),
    ["Net pay", data.netPay],
    ...(data.carriedOut ? [["Carried to the next statement", data.carriedOut] as [string, number]] : []),
    ...data.escrow.map(({ name, balance }): [string, number] => [`${name} balance`, balance]),
  ];
  return (
    <section className="card list" aria-label="Totals">
      {rows.map(([name, amount]) => (
        <div key={name} className="row">
          <b>{name}</b>
          <span className="amount">{money(amount)}</span>
        </div>
      ))}
    </section>
  );
}
