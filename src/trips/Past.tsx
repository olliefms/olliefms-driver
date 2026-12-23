import { useQuery } from "@tanstack/react-query";
import { useApp, useTitle } from "../context.js";
import { Back } from "../shell/Shell.js";
import { TripRow } from "./TripPage.js";

export function Past() {
  useTitle("Past trips");
  const { client } = useApp().session;
  const { data, error } = useQuery({
    queryKey: ["trips", "past"],
    queryFn: async () =>
      (
        await client.trips.list({
          status: ["delivered", "completed", "cancelled"],
          order: "newest",
          limit: 50,
        })
      ).items,
  });
  return (
    <>
      <Back to="/more" />
      <h1>Past trips</h1>
      {error && !data && <p className="card">{error.message}</p>}
      {data && (
        <section className="card list" aria-label="Trips">
          {data.length ? data.map((trip) => <TripRow key={trip.id} trip={trip} />) : <p>None yet.</p>}
        </section>
      )}
    </>
  );
}
