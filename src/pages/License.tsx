import { can } from "@olliefms/sdk";
import { useQuery } from "@tanstack/react-query";
import { useApp, useMe, useNow, useTitle } from "../context.js";
import { Back, Plain } from "../shell/Shell.js";
import { dayOf, days, daysBetween } from "../time.js";
import { dayWords } from "../truck/model.js";

const NAME = "License and medical card";
/** How long before the end the page points it out, about as long as a renewal takes. */
const SOON = 60;

/** What the office has on file. The number stays off the screen, and the page isn't kept on the phone. */
export function License() {
  useTitle(NAME);
  const { client } = useApp().session;
  const allowed = can(useMe(), "drivers.getOwn");
  const today = dayOf(useNow());
  const { data, error } = useQuery({
    queryKey: ["license"],
    enabled: allowed,
    retry: false,
    queryFn: () => client.drivers.getOwn(),
  });
  if (!allowed) return <Plain title="You can't open this">{<p>Ask your administrator.</p>}</Plain>;
  if (!data)
    return error ? (
      <Plain title="Can't open this now">{<p>{error.message}</p>}</Plain>
    ) : (
      <p className="dim">Loading…</p>
    );
  const kind = [
    data.licenseState,
    data.cdlClass && `Class ${data.cdlClass}`,
    data.cdlEndorsements.length > 0 && `Endorsements ${data.cdlEndorsements.join(", ")}`,
  ].filter(Boolean);
  return (
    <>
      <Back to="/more" />
      <h1>{NAME}</h1>
      <section className="card list" aria-label="On file">
        <Expiry name="License" more={kind.join(", ")} on={data.licenseExpiresOn} today={today} />
        <Expiry name="Medical card" on={data.medicalCardExpiresOn} today={today} />
      </section>
    </>
  );
}

function Expiry({
  name,
  more,
  on,
  today,
}: {
  name: string;
  more?: string;
  on: string | null;
  today: string;
}) {
  const left = on ? daysBetween(today, on) : undefined;
  return (
    <div className="row">
      <span>
        <b>{name}</b>
        {more && <small>{more}</small>}
      </span>
      {on && left !== undefined ? (
        <span className={left <= SOON ? "warn" : undefined}>
          {left < 0 ? "Expired" : "To"} {dayWords(on)}
          {left >= 0 && left <= SOON && (
            <small className="warn">{left ? `${days(left)} left` : "Today"}</small>
          )}
        </span>
      ) : (
        <span className="warn">Not on file</span>
      )}
    </div>
  );
}
