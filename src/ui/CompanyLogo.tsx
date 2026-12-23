import { useState } from "react";
import { useApp, useMe, useOnline } from "../context.js";

/** The company's logo, on white because it was made for paper. Nothing where there is none, or it can't load. */
export function CompanyLogo() {
  const { server } = useApp().config;
  const { brand } = useMe();
  const online = useOnline();
  const [failed, setFailed] = useState<string>();
  // The server gives its path only.
  const url = brand?.logoUrl && new URL(brand.logoUrl, server).href;
  // Tried again when signal is back.
  const tried = `${url} ${online}`;
  if (!url || tried === failed) return null;
  return <img className="logo" src={url} alt={brand.name} onError={() => setFailed(tried)} />;
}
