import { useMutation } from "@tanstack/react-query";
import { plain } from "../problem.js";

/** Hands the PDF to the phone: its own share sheet where there is one, which can also save and print. */
export function Pdf(props: { name: string; read: () => Promise<{ blob(): Promise<Blob> }> }) {
  const load = useMutation({
    networkMode: "always",
    mutationFn: async () => {
      const name = `${props.name}.pdf`;
      const file = new File([await (await props.read()).blob()], name, { type: "application/pdf" });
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
