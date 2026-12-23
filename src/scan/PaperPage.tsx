import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { useApp, useMe, useTitle } from "../context.js";
import { plain } from "../problem.js";
import { Plain } from "../shell/Shell.js";
import { DAY, when } from "../time.js";
import { Sure } from "../ui/Sure.js";
import { nameOf } from "./kinds.js";

/** One page of a paper. */
export function PageView(props: { name: readonly unknown[]; number: number; read: () => Promise<Blob> }) {
  const { name, number, read } = props;
  const { data, error } = useQuery({
    queryKey: ["page", ...name],
    staleTime: Number.POSITIVE_INFINITY, // a page never changes
    gcTime: 60_000,
    queryFn: read,
  });
  const [url, setUrl] = useState<string>();
  const type = data?.type ?? "";
  useEffect(() => {
    if (!data) return;
    const made = URL.createObjectURL(new Blob([data], { type }));
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [data, type]);
  if (error) return <p className="card">{error.message}</p>;
  if (!url) return <p className="dim">Loading page {number}…</p>;
  // Browsers other than an iPhone's can't draw its own format.
  return type.startsWith("image/") && type !== "image/heic" ? (
    <img className="paper" src={url} alt={`Page ${number}`} />
  ) : (
    <a className="button" href={url} download={`page-${number}${type === "application/pdf" ? ".pdf" : ""}`}>
      Page {number}
    </a>
  );
}

export function PaperPages({ id }: { id: string }) {
  const { client } = useApp().session;
  const { data, error } = useQuery({
    queryKey: ["papers", "one", id],
    queryFn: () => client.documents.get(id),
    retry: false,
  });
  if (error) return <p className="card">{error.message}</p>;
  return data?.pages.map(({ number }) => (
    <PageView
      key={number}
      name={["paper", id, number]}
      number={number}
      read={async () => await (await client.documents.pageContent(id, number)).blob()}
    />
  ));
}

export function PaperPage() {
  const { paper: id = "" } = useParams();
  const { client } = useApp().session;
  const me = useMe();
  const go = useNavigate();
  const queries = useQueryClient();
  const { data, error } = useQuery({
    queryKey: ["papers", "one", id],
    queryFn: () => client.documents.get(id),
    retry: false,
  });
  const remove = useMutation({
    networkMode: "always",
    mutationFn: () => client.documents.archive(id),
    onSuccess: () => {
      void queries.invalidateQueries({ queryKey: ["papers"] });
      go(-1);
    },
  });
  useTitle(data ? nameOf(data.type) : "Paper");
  if (!data) return error ? <Plain title="Can't open this paper">{<p>{error.message}</p>}</Plain> : null;
  // The server lets whoever sent it take it back for a day.
  const mine = data.uploadedBy === me.id && Date.now() - Date.parse(data.createdAt) < DAY;
  return (
    <>
      <h1>{nameOf(data.type)}</h1>
      <p className="dim">{when(data.createdAt)}</p>
      {data.notes && <p className="notes">{data.notes}</p>}
      <PaperPages id={id} />
      {remove.error && (
        <p className="warn box" role="alert">
          {plain(remove.error)}
        </p>
      )}
      {mine && (
        <Sure ask="Remove this paper" act="Remove" busy={remove.isPending} go={() => remove.mutate()} />
      )}
    </>
  );
}
