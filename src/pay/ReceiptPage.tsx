import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { useApp, useEntries, useMe, useTitle } from "../context.js";
import { can, whyNot } from "../may.js";
import { outbox, type Pages } from "../outbox.js";
import { plain } from "../problem.js";
import { PageShots, tooMuch } from "../scan/PageShots.js";
import { PaperPages } from "../scan/PaperPage.js";
import { amountProblem } from "../scan/Scan.js";
import { Back, Plain } from "../shell/Shell.js";
import { saySending } from "../shell/said.js";
import { amountOf, money } from "../ui/money.js";
import { Sure } from "../ui/Sure.js";
import { useUnsaved } from "../ui/unsaved.js";
import { categoryOf, dated, type Expense, paidHow, verdict } from "./model.js";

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
  const waiting = useEntries().find(({ what }) => what.kind === "paper" && what.expense === id)?.what;
  const back = waiting?.kind === "paper" && !!waiting.again;
  useTitle("Receipt");
  if (!can(me, "expenses.get")) return <Plain title={whyNot(me, "expenses.get", "You can't open this")} />;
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
        {paidHow(data) && <p className="notes">{paidHow(data)}</p>}
        {data.review?.note && <p className="notes">{data.review.note}</p>}
        {data.voided && <p className="notes">{data.voided.reason}</p>}
      </section>
      {data.notes && <p className="card notes">{data.notes}</p>}
      {data.status === "rejected" && !back && can(me, "expenses.resubmit") && <Again data={data} />}
      {data.documentIds.map((paper) => (
        <PaperPages key={paper} id={paper} />
      ))}
      {!waiting &&
        data.status === "submitted" &&
        !data.review &&
        !data.resubmission &&
        data.submittedBy === me.id && <Withdraw id={id} />}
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
  const problem = tooMuch(pages) ?? amountProblem(amount);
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
            saySending("Sending it back");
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
  const remove = useMutation({
    networkMode: "always",
    mutationFn: () => client.expenses.delete(id),
    onSuccess: () => {
      void queries.invalidateQueries({ queryKey: ["receipts", "list"] });
      go(LIST);
    },
  });
  return (
    <>
      <Sure ask="Delete this receipt" act="Delete" busy={remove.isPending} go={() => remove.mutate()} />
      {remove.error && (
        <p className="warn box" role="alert">
          {plain(remove.error)}
        </p>
      )}
    </>
  );
}
