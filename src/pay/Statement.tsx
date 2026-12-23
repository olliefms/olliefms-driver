import { useMutation, useQuery } from "@tanstack/react-query";
import { useParams } from "react-router";
import { useApp, useTitle } from "../context.js";
import { plain } from "../problem.js";
import { Back, Plain } from "../shell/Shell.js";
import { money } from "../ui/money.js";
import { dated, grouped, period, type Settlement } from "./model.js";

const METHOD = { ach: "ACH", check: "check", cash: "cash", card: "card", other: "other" };

export function Statement() {
  const { statement: id = "" } = useParams();
  const { client } = useApp().session;
  const { data, error } = useQuery({
    queryKey: ["statements", "one", id],
    queryFn: () => client.settlements.get(id),
    retry: false,
  });
  useTitle("Statement");
  if (!data) return error ? <Plain title="Can't open this statement">{<p>{error.message}</p>}</Plain> : null;
  const { payment } = data;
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
              <span>{line.amount === null ? "" : money(line.amount)}</span>
            </div>
          ))}
        </section>
      ))}
      <Totals data={data} />
      <Pdf data={data} />
    </>
  );
}

function Totals({ data }: { data: Settlement }) {
  const rows: [string, number][] = [
    ["Earnings", data.earnings],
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
          <span>{money(amount)}</span>
        </div>
      ))}
    </section>
  );
}

/** Hands the PDF to the phone: its own share sheet where there is one, which can also save and print. */
function Pdf({ data }: { data: Settlement }) {
  const { client } = useApp().session;
  const load = useMutation({
    networkMode: "always",
    mutationFn: async () => {
      const name = `${data.number ?? "statement"}.pdf`;
      const file = new File([await (await client.settlements.pdf(data.id)).blob()], name, {
        type: "application/pdf",
      });
      const url = URL.createObjectURL(file);
      const link = Object.assign(document.createElement("a"), { href: url, download: name });
      if (!navigator.canShare?.({ files: [file] })) link.click();
      else
        await navigator.share({ files: [file] }).catch((e) => {
          // Closed by the driver is an answer. A phone that took the wait for the file as too long gets it anyway.
          if (e?.name !== "AbortError") link.click();
        });
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    },
  });
  return (
    <>
      <button type="button" className="button" disabled={load.isPending} onClick={() => load.mutate()}>
        {load.isPending ? "Loading…" : "PDF"}
      </button>
      {load.error && (
        <p className="warn box" role="alert">
          {plain(load.error)}
        </p>
      )}
    </>
  );
}
