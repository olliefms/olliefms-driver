import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { useApp, useTitle } from "../context.js";
import { Legal } from "./Legal.js";

/** Open to everyone, signed in or not. */
export function About() {
  const { config, theme, themeProblem, session } = useApp();
  useTitle("About");
  const server = useQuery({
    queryKey: ["server-version"],
    queryFn: () => session.client.system.version(),
    retry: 1,
  });
  return (
    <main className="notice">
      <Link to={session.signedIn() ? "/more" : "/"}>Back</Link>
      <h1>About</h1>
      <Legal />
      <section className="card">
        <p>
          Server: {config.server}
          {server.data && `, version ${server.data.version}`}
          {server.error && ", not reachable now"}
        </p>
        <p>
          Theme: {theme.name}
          {theme.version && ` ${theme.version}`}
          {theme.publisher && `, by ${theme.publisher}`}
        </p>
        {config.problem && <p className="warn box">{config.problem}</p>}
        {config.unknown && (
          <p className="warn box">Unknown settings in config.json: {config.unknown.join(", ")}</p>
        )}
        {themeProblem && <p className="warn box">The theme couldn't be used: {themeProblem}</p>}
      </section>
    </main>
  );
}
