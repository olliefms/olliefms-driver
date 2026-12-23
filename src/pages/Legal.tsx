/** The app's legal notices, for everyone who can reach the app: it works without settings, a server or a sign-in. */
export function Legal() {
  return (
    <section className="card">
      <b>OllieFMS Driver {__APP_VERSION__}</b>
      <p>Copyright © 2026 OG Holdings US, Inc.</p>
      <p>
        This is free software under the{" "}
        <a href="/licenses/LICENSE.txt">GNU Affero General Public License, version 3</a>. You may share and
        change it under those terms.
      </p>
      <p>It comes with no warranty, to the extent the law allows.</p>
      <p>
        <a href={__SOURCE_URL__}>Source code for this version</a>
      </p>
      <p>
        <a href="/licenses/third-party.txt">Third-party licenses</a>
      </p>
    </section>
  );
}
