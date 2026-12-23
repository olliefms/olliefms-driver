import { Link, useParams } from "react-router";
import { useApp, useMe, useTitle } from "../context.js";
import { PageView } from "../scan/PaperPage.js";
import { Back, Plain } from "../shell/Shell.js";
import { type Book, readPage } from "./book.js";
import { dayWords } from "./model.js";
import { useBook } from "./queries.js";

type Item = Book["items"][number];
const holderOf = ({ holder }: Item) => (holder.kind === "company" ? undefined : holder.label);

export function PermitBook() {
  useTitle("Permit book");
  const { data, error } = useBook(useMe());
  if (!data) return error ? <Plain title="Can't open the permit book">{<p>{error.message}</p>}</Plain> : null;
  return (
    <>
      <Back to="/truck" />
      <h1>Permit book</h1>
      {data.missing.map(({ type, label, holder }) => (
        <p key={`${type} ${holder.id}`} className="warn box">
          Not on file: {label}
          {holder.kind !== "company" && `, ${holder.label}`}
        </p>
      ))}
      <section className="card list" aria-label="Papers">
        {data.items.length === 0 && <p>Nothing in it yet.</p>}
        {data.items.map((item) => (
          <Link key={item.id} className="row" to={`/truck/permits/${item.id}`}>
            <span>
              <b>{item.label}</b>
              <small>{[holderOf(item), item.number].filter(Boolean).join(", ")}</small>
            </span>
            {item.expiresOn && <span>To {dayWords(item.expiresOn)}</span>}
          </Link>
        ))}
      </section>
    </>
  );
}

export function PermitPage() {
  const { permit: id } = useParams();
  const { client } = useApp().session;
  const { data, error } = useBook(useMe());
  const item = data?.items.find((one) => one.id === id);
  useTitle(item?.label ?? "Permit book");
  if (!data) return error ? <Plain title="Can't open this paper">{<p>{error.message}</p>}</Plain> : null;
  if (!item) return <Plain title="This paper is no longer in the book" />;
  const facts = [
    ["For", holderOf(item)],
    ["Number", item.number],
    ["From", item.issuer],
    ["States", item.jurisdictions.join(", ")],
    ["Starts", item.validFrom && dayWords(item.validFrom)],
    ["Ends", item.expiresOn && dayWords(item.expiresOn)],
  ].filter(([, value]) => value);
  const pages = item.documents.flatMap((one) =>
    Array.from({ length: one.pages }, (_, i) => ({ document: one.id, number: i + 1 })),
  );
  return (
    <>
      <Back to="/truck/permits" />
      <h1>{item.label}</h1>
      <section className="card list" aria-label="Details">
        {facts.map(([name, value]) => (
          <div key={name} className="row">
            <b>{name}</b>
            <span>{value}</span>
          </div>
        ))}
      </section>
      {pages.length === 0 && <p className="dim">No scan on file.</p>}
      {pages.map(({ document, number }, i) => (
        <PageView
          key={`${document} ${number}`}
          name={["book", document, number]}
          number={i + 1}
          read={() => readPage(client, document, number)}
        />
      ))}
    </>
  );
}
