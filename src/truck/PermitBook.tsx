import { Fragment, type ReactNode } from "react";
import { Link, useParams } from "react-router";
import { useApp, useMe, useTitle } from "../context.js";
import { PageView } from "../scan/PaperPage.js";
import { Back, Plain } from "../shell/Shell.js";
import { dayOf } from "../time.js";
import { streetOf } from "../trips/Site.js";
import { dial } from "../ui/phone.js";
import { type Book, type Lease, readPage } from "./book.js";
import { dayWords } from "./model.js";
import { useBook } from "./queries.js";

type Item = Book["items"][number];
const carrierName = ({ carrier }: Lease) => carrier.legalName ?? carrier.name;
const hasEnded = ({ endsOn }: Lease) => !!endsOn && endsOn < dayOf(Date.now());
/** Whose paper it is, unless the company's. The carrier goes by one name throughout. */
const holderOf = ({ holder }: Pick<Item, "holder">, lease: Book["lease"]) =>
  holder.kind === "company"
    ? undefined
    : lease && holder.id === lease.carrier.id
      ? carrierName(lease)
      : holder.label;
const LEASE_PAPERS: Record<string, string> = {
  lease_statement: "Statement of lease",
  lease_agreement: "Lease agreement",
};

export function PermitBook() {
  useTitle("Permit book");
  const { data, error } = useBook(useMe());
  if (!data) return error ? <Plain title="Can't open the permit book">{<p>{error.message}</p>}</Plain> : null;
  const { lease } = data;
  return (
    <>
      <Back to="/truck" />
      <h1>Permit book</h1>
      {data.missing.map(({ type, label, holder }) => (
        <p key={`${type} ${holder.id}`} className="warn box">
          Not on file: {[label, holderOf({ holder }, lease)].filter(Boolean).join(", ")}
        </p>
      ))}
      <section className="card list" aria-label="Papers">
        {lease && (
          <Link className="row" to="/truck/permits/lease">
            <span>
              <b>Leased to {carrierName(lease)}</b>
              <small>
                {[
                  lease.carrier.dotNumber && `USDOT ${lease.carrier.dotNumber}`,
                  lease.carrier.mcNumber && `MC ${lease.carrier.mcNumber}`,
                ]
                  .filter(Boolean)
                  .join(", ")}
              </small>
            </span>
            {lease.endsOn && (
              <span className={hasEnded(lease) ? "warn" : ""}>
                {hasEnded(lease) ? "Ended" : "To"} {dayWords(lease.endsOn)}
              </span>
            )}
          </Link>
        )}
        {data.items.length === 0 && !lease && <p>Nothing in it yet.</p>}
        {data.items.map((item) => (
          <Link key={item.id} className="row" to={`/truck/permits/${item.id}`}>
            <span>
              <b>{item.label}</b>
              <small>{[holderOf(item, lease), item.number].filter(Boolean).join(", ")}</small>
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
  const { data, error } = useBook(useMe());
  const item = data?.items.find((one) => one.id === id);
  useTitle(item?.label ?? "Permit book");
  if (!data) return error ? <Plain title="Can't open this paper">{<p>{error.message}</p>}</Plain> : null;
  if (!item) return <Plain title="This paper is no longer in the book" />;
  return (
    <Paper
      title={item.label}
      facts={[
        ["For", holderOf(item, data.lease)],
        ["Number", item.number],
        ["From", item.issuer],
        ["States", item.jurisdictions.join(", ")],
        ["Starts", item.validFrom && dayWords(item.validFrom)],
        ["Ends", item.expiresOn && dayWords(item.expiresOn)],
      ]}
      documents={item.documents}
    />
  );
}

export function LeasePage() {
  const { data, error } = useBook(useMe());
  useTitle("Lease");
  if (!data) return error ? <Plain title="Can't open the lease">{<p>{error.message}</p>}</Plain> : null;
  if (!data.lease) return <Plain title="The lease is no longer in the book" />;
  const { carrier, number, startsOn, endsOn, documents } = data.lease;
  return (
    <Paper
      title="Lease"
      facts={[
        ["Truck", data.truck?.unitNumber],
        ["Carrier", carrierName(data.lease)],
        ["USDOT", carrier.dotNumber],
        ["MC", carrier.mcNumber],
        ["Address", carrier.address && streetOf({ address: carrier.address })],
        ["Phone", carrier.phone && <a href={dial(carrier.phone)}>{carrier.phone}</a>],
        ["Lease number", number],
        ["Starts", dayWords(startsOn)],
        [hasEnded(data.lease) ? "Ended" : "Ends", endsOn && dayWords(endsOn)],
      ]}
      documents={[...documents]
        // The statement is what an officer asks for; the agreement says what the carrier pays.
        .sort((a, b) => Number(b.type === "lease_statement") - Number(a.type === "lease_statement"))
        .map((one) => ({ ...one, title: LEASE_PAPERS[one.type] }))}
    />
  );
}

/** One paper of the book: what it says, and its pages. */
function Paper(props: {
  title: string;
  facts: [string, ReactNode][];
  documents: (Item["documents"][number] & { title?: string })[];
}) {
  const { client } = useApp().session;
  const pages = props.documents.flatMap((one) =>
    Array.from({ length: one.pages }, (_, i) => ({
      document: one.id,
      number: i + 1,
      title: i ? undefined : one.title,
    })),
  );
  return (
    <>
      <Back to="/truck/permits" />
      <h1>{props.title}</h1>
      <section className="card list" aria-label="Details">
        {props.facts.map(
          ([name, value]) =>
            value && (
              <div key={name} className="row">
                <b>{name}</b>
                <span>{value}</span>
              </div>
            ),
        )}
      </section>
      {pages.length === 0 && <p className="dim">No scan on file.</p>}
      {pages.map(({ document, number, title }, i) => (
        <Fragment key={`${document} ${number}`}>
          {title && <h2>{title}</h2>}
          <PageView
            name={["book", document, number]}
            number={i + 1}
            read={() => readPage(client, document, number)}
          />
        </Fragment>
      ))}
    </>
  );
}
