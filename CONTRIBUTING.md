# Contributing to the OllieFMS driver app

## Licensing and the CLA

The app is owned by OG Holdings US, Inc. and licensed under the GNU Affero
General Public License, version 3.

Every contributor signs the
[OllieFMS Contributor License Agreement](https://github.com/olliefms/olliefms-server/blob/main/docs/legal/CLA.md)
before their first pull request is merged; one signature covers every OllieFMS
project. To sign, post the comment that section 7 of the agreement gives on your
pull request. Pull requests opened by AI agents or bots count as contributions of
the person or entity that runs them, who must have signed.

Maintainers: do not merge code or documentation from anyone who has not signed,
including code copied from elsewhere. Code under another licence needs that
licence to be compatible with the AGPL and with OG Holdings' commercial terms.

## Running it

With Node 22 or newer and a server on `localhost:3000`:

```sh
npm ci
npm run dev        # http://localhost:5173, set up by config.local.json
npm run lint && npm run typecheck && npm test
```

The end-to-end tests start a server from its source, with an empty Postgres
database that has pgvector, and drive the built app in a browser:

```sh
npm run build
SERVER_DIR=../olliefms-server DATABASE_URL=postgres://… npm run e2e
```

Use a new database for each run: what an earlier one left behind changes the sums and the lists.

`e2e/server-version` is the server commit that CI tests against.

## How to work

Read [AGENTS.md](AGENTS.md) for the codebase's rules. A new or changed setting is
documented in `docs/self-hosting.md` in the same pull request.
