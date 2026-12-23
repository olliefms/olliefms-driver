import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { useApp, useMe, useTitle } from "../context.js";
import { plain } from "../problem.js";
import { Plain } from "../shell/Shell.js";
import { DAY, when } from "../time.js";
import { nameOf } from "./kinds.js";

/** One page as the server has it. */
function Page({ paper, number, type }: { paper: string; number: number; type: string }) {
  const { client } = useApp().session;
  const { data, error } = useQuery({
    queryKey: ["papers", "page", paper, number],
    staleTime: Number.POSITIVE_INFINITY, // a page never changes
    gcTime: 60_000,
    queryFn: async () => await (await client.documents.pageContent(paper, number)).blob(),
  });
  const [url, setUrl] = useState<string>();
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
  return data?.pages.map(({ number, mediaType }) => (
    <Page key={number} paper={id} number={number} type={mediaType} />
  ));
}

export function PaperPage() {
  const { paper: id = "" } = useParams();
  const { client } = useApp().session;
  const me = useMe();
  const go = useNavigate();
  const queries = useQueryClient();
  const [asks, setAsks] = useState(false);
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
      {mine &&
        (asks ? (
          <div className="two">
            <button type="button" className="button" onClick={() => setAsks(false)}>
              Keep
            </button>
            <button
              type="button"
              className="button"
              disabled={remove.isPending}
              onClick={() => remove.mutate()}
            >
              Remove
            </button>
          </div>
        ) : (
          <button type="button" className="button" onClick={() => setAsks(true)}>
            Remove this paper
          </button>
        ))}
    </>
  );
}
