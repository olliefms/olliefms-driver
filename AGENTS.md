# Working on the OllieFMS driver app

A static React app for a driver's phone. The design record, with the reasons, is
https://claude.ai/artifact/KqCgaNaJfDzvChaQbfXgz9 (DA1 on).

## Layout

- `src/config.ts`: the install's settings, read from `/config.json` at start. The `Caddyfile` writes it, and fills in `{tenant}` from the address asked for.
- `src/auth/session.ts`: sign-in, the tokens, sign-out. `WANTED` is the access the app asks for.
- `src/company.ts`: the company as anyone may see it, for the page before sign-in. `/v1/brand`, asked here and in
  `closed.ts`, is the one call that doesn't go through the SDK.
- `src/closed.ts`: a company whose account is closed or suspended.
- `src/may.ts`: what this driver is offered. Use its `can`, not the SDK's: it leaves out what the company switched off.
- `src/install.ts`, `src/pages/InstallSteps.tsx`: putting the app on the phone.
- `src/outbox.ts`: what the driver entered and the server doesn't have yet. `src/send.ts` sends one entry and
  decides what became of it. `src/trips/record.ts` is what the pages call.
- `src/kept.ts`: the copy of what was read, for opening with no signal. `src/db.ts`: the browser's database.
- `src/trips/`: the trip and its stops. `model.ts` turns a trip into words. `withEntries` lays what waits to be
  sent over what was read. `news.ts` puts the changes that the server lists for the driver into words.
- `src/scan/`: photos of papers: taking them, making them smaller, guessing what they are, and a stop's papers.
- `src/pay/`: statements, days away from home, bonuses, and receipts with what became of them. `calls.ts` describes
  the calls for the second and third to the SDK, which is from before them.
- `src/notices/`: alerts: the list, and Web Push. `public/push.js` is the service worker's part of it.
- `src/shell/`: the frame, and the line that says what was just done.
- `src/hours/`: what is left on the driver's log, typed in by them, and the server's plan for the trip. For planning, never a log.
- `src/truck/`: the truck, its trailers and defects, and the permit book, whose pages `book.ts` keeps on the phone.
- `src/inspect/`: inspection reports (DVIR): filling one in, signing for the last one, and past ones. `model.ts` turns answers into
  what is sent.
- `src/theme/`: themes, in the office app's format. `company.ts` puts the company's palette over one, or its main color when the server is older.
- `test/`: Vitest. `e2e/`: Playwright, against a real server.

## Rules

- **Nothing a driver enters is lost silently.** Every change goes through the outbox, which writes it down before
  it is sent. The browser's database answers late, so `src/noted.ts` notes it in localStorage first, before the
  screen says that it waits to be sent. One with photos can't be noted: the menu says "keep the app open" until it is written. The server's refusal is shown, and stays until the driver deals with it.
- **An entry is sent once, in order, and only as the person who made it.** It keeps its idempotency key until the
  server refuses it. The trip is read before each time is
  sent, so it never overwrites one that a person entered meanwhile, unless the driver has seen it and insists.
- **A closed or suspended company is treated like no signal, not as a refusal.** The server's 403 `company-closed` stops every call
  through the SDK's client but `GET /v1/me` and the server's version. `tenant-suspended` stops those too, and the renewal of the
  sign-in: only `GET /v1/brand` is asked then. What was entered waits. The server is asked again on opening, on coming into
  view, by "Check again" and every 15 minutes.
- **The app never tracks the driver.** No location in the background, and none sent with an entry.
- **It asks for a driver's access only,** whatever else the person may do. New access goes in `WANTED`, and reaches
  people when they next sign in.
- **It has to work as an installed web app on Android and iPhone.** An iPhone has no install button, no background
  sync, and shows alerts only for an app on the Home Screen, which doesn't share the browser's sign-in.
- **One big button for the thing to do next.** Buttons are at least 44 px high, and one that replaces another under
  the thumb waits before it can be pressed.
- **Words are short and standard,** and don't explain what the screen shows.
- **A stop's times are shown on the stop's own clock.**
- Raise `SHAPE` in `src/kept.ts` when a page needs something that an older kept copy lacks.
- **Papers have a lane of their own in the outbox, and so do tips, hours and what is done to the truck,** so a slow upload never holds up an arrival. Their photos are kept
  beside the entry (`pages`), and a paper that takes several requests moves on a step at a time.
- The server takes no driver's paper that belongs to nothing: link it to a stop, or enter the receipt first.
- **Hours never say more than the log did.** "Since" is never filled in for the driver, since an old rest carried over makes a tired
  driver look rested; hours typed over 15 minutes before Save are asked for again; and the plan is hidden while hours wait to be sent. The form never starts from the hours entered before: an old rest would count as unbroken. The server takes time parked for a break or a rest, as an estimate. Say so, and don't ask the driver about it (Jim, 2026-12-24). Where it can't tell (`unusable`), the page asks for the hours.
- **A signed inspection report is sent as it was signed,** in the truck's lane, after the hook of a trailer it covers and before the next
  signature. Its photos follow by themselves. The list and the words to sign stay what they were when the driver began.
- **Never say that a report with nothing wrong is required by law.** The company decides whether to ask for one.
- **No money is kept on the phone** but in a receipt that isn't sent yet, and nothing read as one person stays for the next: add new keys to `clear()` in
  `session.ts`. The outbox outlasts a sign-in that ended by itself, and knows whose it is.
- **Nothing the server sends stays in the browser's own cache:** both clients in `session.ts` fetch with `no-store`.
- What can't be undone goes behind `ui/Sure.tsx`, which a double tap can't get through.
- **Every server call but `/v1/brand` goes through `@olliefms/sdk`,** in `vendor/` until it is on npm. `npm run sdk:update` rebuilds
  it; then set `e2e/server-version` to the commit in its `spec/server.json`.
- **No inline scripts or styles, and no other hosts:** the policy in the `Caddyfile` refuses them.
- Colors come only from the theme's variables, in pairs that `src/theme/theme.ts` checks. `button` is for what is filled and has words on it, `accent` for marks without words.
- The About page, with its copyright, licence, warranty and source lines, stays reachable by everyone.
- WCAG 2.2 AA: works by keyboard, and never says something by color alone.
