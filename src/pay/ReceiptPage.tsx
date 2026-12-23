import { can } from "@olliefms/sdk";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { useApp, useEntries, useMe, useTitle } from "../context.js";
import { outbox, type Pages } from "../outbox.js";
import { plain } from "../problem.js";
import { PageShots } from "../scan/PageShots.js";
import { PaperPages } from "../scan/PaperPage.js";
import { problemWith } from "../scan/Scan.js";
import { Back, Plain } from "../shell/Shell.js";
import { say } from "../shell/said.js";
import { amountOf, money } from "../ui/money.js";
import { useUnsaved } from "../ui/unsaved.js";
import { categoryOf, dated, type Expense, verdict } from "./model.js";

const LIST = "/pay?show=receipts";

export function ReceiptPage() {
  const { receipt: id = "" } = useParams();
  const { client } = useApp().session;
  const me = useMe();
  const { data, error } = useQuery({
    queryKey: ["receipts", "one", id],
    queryFn: () => client.expenses.get(id),
    retry: false,
  });
  const back = useEntries().some(({ what }) => what.kind === "paper" && !!what.again && what.expense === id);
  useTitle("Receipt");
  if (!data) return error ? <Plain title="Can't open this receipt">{<p>{error.message}</p>}</Plain> : null;
  const { says, tone } = verdict(data);
  return (
    <>
      <Back to={LIST} />
      <div>
        <h1>
          {categoryOf(data)}, {money(data.amount)}
        </h1>
        <p className="dim">
          {[data.vendor, dated(data.incurredOn), `paid by ${data.paidBy === "driver" ? "me" : "company"}`]
            .filter(Boolean)
            .join(", ")}
        </p>
      </div>
      <section className="card" aria-label="Decision">
        <b className={{ good: "good", watch: "warn", plain: "" }[tone]}>
          {back ? "Waiting to be sent back" : says}
        </b>
        {data.review?.note && <p className="notes">{data.review.note}</p>}
        {data.voided && <p className="notes">{data.voided.reason}</p>}
      </section>
      {data.notes && <p className="card notes">{data.notes}</p>}
      {data.status === "rejected" && !back && can(me, "expenses.resubmit") && <Again data={data} />}
      {data.documentIds.map((paper) => (
        <PaperPages key={paper} id={paper} />
      ))}
      {data.status === "submitted" && !data.review && !data.resubmission && data.submittedBy === me.id && (
        <Withdraw id={id} />
      )}
    </>
  );
}

/** Sends a rejected one back, with a better photo, another amount or a word to the office. */
function Again({ data }: { data: Expense }) {
  const go = useNavigate();
  const [pages, setPages] = useState<Pages>([]);
  const [busy, setBusy] = useState(false);
  const [amount, setAmount] = useState(data.amount.toFixed(2));
  const [note, setNote] = useState("");
  const [tried, setTried] = useState(false);
  const pressed = useRef(false);
  const problem = problemWith("the amount", amount, true);
  const changed = amountOf(amount) !== data.amount;
  useUnsaved(changed || !!note || pages.length > 0);
  return (
    <form
      className="card"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        setTried(true);
        if (problem || pressed.current) return;
        pressed.current = true;
        const label = `${categoryOf(data)}, sent back`;
        const again = { amount: changed ? (amountOf(amount) ?? null) : null };
        const paper = {
          kind: "paper" as const,
          type: "receipt" as const,
          label,
          note: note.trim() || null,
          expense: data.id,
          uploaded: pages.length === 0,
          again,
        };
        void outbox
          .add({ trip: "", tripNumber: "", stop: "", stopName: "", timezone: "", what: paper }, pages)
          .then(() => {
            say(navigator.onLine ? "Sending it back" : "Saved, sends when you have signal");
            go(LIST);
          });
      }}
    >
      <h2>Send again</h2>
      <PageShots pages={pages} change={setPages} busy={busy} setBusy={setBusy} />
      <label className="field">
        Amount
        <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
      </label>
      <label className="field">
        Note
        <input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
      </label>
      {tried && problem && (
        <p className="warn box" role="alert">
          {problem}
        </p>
      )}
      <button type="submit" className="button go" disabled={busy}>
        Send again
      </button>
    </form>
  );
}

function Withdraw({ id }: { id: string }) {
  const { client } = useApp().session;
  const queries = useQueryClient();
  const go = useNavigate();
  const [asks, setAsks] = useState(false);
  const remove = useMutation({
    networkMode: "always",
    mutationFn: () => client.expenses.delete(id),
    onSuccess: () => {
      void queries.invalidateQueries({ queryKey: ["receipts", "list"] });
      go(LIST);
    },
  });
  if (!asks)
    return (
      <button type="button" className="button" onClick={() => setAsks(true)}>
        Delete this receipt
      </button>
    );
  return (
    <>
      <div className="two">
        <button type="button" className="button" onClick={() => setAsks(false)}>
          Keep
        </button>
        <button type="button" className="button" disabled={remove.isPending} onClick={() => remove.mutate()}>
          Delete
        </button>
      </div>
      {remove.error && (
        <p className="warn box" role="alert">
          {plain(remove.error)}
        </p>
      )}
    </>
  );
}
