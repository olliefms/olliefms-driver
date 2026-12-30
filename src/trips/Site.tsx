import { dial } from "../ui/phone.js";
import type { Stop } from "./model.js";

type Facility = NonNullable<Stop["facility"]>;

export const streetOf = ({ address }: Pick<Facility, "address">): string =>
  [
    address.line1,
    address.line2,
    `${address.city}, ${address.state}${address.postalCode ? ` ${address.postalCode}` : ""}`,
  ]
    .filter(Boolean)
    .join(", ");

/** Opens an address in the phone's own maps or GPS app. */
export function mapsLink({ address, lat, lng }: Facility, agent = navigator.userAgent): string {
  const words = encodeURIComponent(
    [address.line1, address.city, address.state, address.postalCode, address.country]
      .filter(Boolean)
      .join(", "),
  );
  if (/iPhone|iPad|Macintosh/.test(agent)) return `https://maps.apple.com/?daddr=${words}`;
  // Android asks which app, so a truck GPS can take it.
  if (/Android/.test(agent)) return `geo:${lat ?? 0},${lng ?? 0}?q=${words}`;
  return `https://www.google.com/maps/dir/?api=1&destination=${words}`;
}

/** Everybody to call at a stop. */
export function Contacts({ stop }: { stop: Stop }) {
  return (stop.facility?.contacts ?? []).map(({ name, role, phone }) => (
    <a className="row" key={`${name} ${phone}`} href={dial(phone)}>
      <span>
        <b>{name}</b>
        {role && <small>{role}</small>}
      </span>
      <span>{phone}</span>
    </a>
  ));
}
