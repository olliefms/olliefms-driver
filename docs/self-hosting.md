# Hosting the driver app yourself

The app is a set of static files. It holds no secrets: it runs on each driver's
phone and talks to your OllieFMS server.

You need a running [olliefms-server](https://github.com/olliefms/olliefms-server),
no older than the commit in [`e2e/server-version`](../e2e/server-version), and an
https address for the app alone, such as `https://driver.example.com`. Phones
install the app, and show its alerts, only over https. It can't share an
address with the office app or live in a folder.

The server needs an https address too, such as `https://api.example.com`. The server's guide
[HTTPS on your own domain](https://github.com/olliefms/olliefms-server/blob/main/docs/operations/https.md)
sets up both addresses with the proxy that comes with it. The server's `.env` has to name it, or sign-in can't work:

```sh
PUBLIC_BASE_URL=https://api.example.com
RP_ID=api.example.com
```

On a server that people already use, read
[Changing the server's address](https://github.com/olliefms/olliefms-server/blob/main/docs/operations/changing-address.md)
before you change these.

## 1. Let the server know about the app

In the server's folder, with its own `docker-compose.yml`:

```sh
docker compose exec server olliefms idp client add --name "OllieFMS Driver" --public --first-party \
  --redirect-uri https://driver.example.com/callback \
  --post-logout-redirect-uri https://driver.example.com/
```

Without Docker, start at `olliefms`. With Apple's `container`, see the server's
[macOS guide](https://github.com/olliefms/olliefms-server/blob/main/docs/operations/macos-containers.md).

This prints a client id. Keep it for step 2: sign-in fails without it. To choose the id
yourself, use the server's `IDP_CLIENTS_FILE`; the app expects `olliefms-driver`
when you set nothing.

Add the app's address to `CORS_ORIGINS` in the server's `.env`, after the ones there:

```sh
CORS_ORIGINS=https://fleet.example.com,https://driver.example.com
```

For alerts, the server also needs a contact address for the phones' push services,
and has to be able to reach them:

```sh
VAPID_SUBJECT=mailto:fleet@example.com
```

The server reads `.env` only when it starts. Run this in its folder to apply the changes:

```sh
docker compose up -d
```

Without Docker, restart the server. With Apple's `container`, run
`opossum -f compose.macos.yml up`.

Google, Apple or Mozilla, whoever made the phone's browser, gets that address
and carries each alert, encrypted so that only the phone can read it. See the
server's guide, [Notifications](https://github.com/olliefms/olliefms-server/blob/main/docs/operations/notifications-and-webhooks.md).

With an outside identity provider, register the app there as a public client
that uses the authorization code flow with PKCE and refresh tokens, with the
same two addresses, and set `OLLIEFMS_IDENTITY_PROVIDER` below.

## 2. Run the app

In another folder, not the server's:

```sh
git clone https://github.com/olliefms/olliefms-driver.git && cd olliefms-driver
docker build -t olliefms-driver \
  --build-arg APP_SOURCE_URL="https://github.com/olliefms/olliefms-driver/tree/$(git rev-parse HEAD)" .
docker run -d -p 8081:8080 -e OLLIEFMS_SERVER=https://api.example.com \
  -e OLLIEFMS_CLIENT_ID=THE_ID_FROM_STEP_1 olliefms-driver
```

Put your reverse proxy, which holds the https certificate, in front of port 8081.
Where it runs on the same machine, as the server's own does, write `-p 127.0.0.1:8081:8080`, so that only the proxy reaches the app.
The office app's guide uses 8080, so both can run on one machine; any free port will do.
With Docker, write `docker run -d --restart unless-stopped` and the rest, to have the app back after a reboot.
With Apple's [`container`](https://github.com/apple/container), write `container`
for `docker` in both commands.

| Setting                      | Default               | What it does                                                                                                                                                                                                  |
| ---------------------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `OLLIEFMS_SERVER`            | the app's own address | The server's address, with `https://` and nothing after the host name. `{tenant}` in it is [the company](#one-app-for-several-companies)                                                                      |
| `OLLIEFMS_CLIENT_ID`         | `olliefms-driver`     | The client id from step 1                                                                                                                                                                                     |
| `OLLIEFMS_IDENTITY_PROVIDER` | none                  | Only for an outside identity provider: its address. If its token address is on another host, give both, separated by a space                                                                                  |
| `OLLIEFMS_THEME`             | the built-in theme    | The path of a theme, such as `/themes/acme/theme.json`, in the office app's [format](https://github.com/olliefms/olliefms-app/blob/main/docs/themes.md)                                                       |
| `OLLIEFMS_SCOPE`             | what a driver uses    | The scopes to ask for at sign-in, separated by spaces. Keep `openid offline_access` in it                                                                                                                     |
| `OLLIEFMS_OFFICE_APP`        | none                  | The office app's address, for a link to it on the page before sign-in, and for somebody whose account isn't a driver's. Not shown in the installed app. If it is wrong, About says so. `{tenant}` works in it |
| `PORT`                       | `8080`                | The port inside the container                                                                                                                                                                                 |

`APP_SOURCE_URL` is a build setting. The About page links to it as the source
code of the version you run. **If you change the app's code, the AGPL requires
you to offer your users your changed source**, so point it at that.

The company's logo and colors need no setting here: once a driver signs in, the
app takes them from the server (`olliefms-server`'s
[brand](https://github.com/olliefms/olliefms-server/blob/main/docs/operations/email-and-branding.md#the-brand),
version `3f5257d` or later). From server `8041a59` on it follows the company's whole palette, by day
and by night, in place of the theme's colors, except those for danger, warning and success (the built-in ones are used if the theme's can't be read on it). The theme's font
and corners stay. With an older server, the main color replaces the theme's for the top bar, buttons
and links, in the nearest shade that can be read, and darker at night. From server `7d056fd` on, the page
before sign-in shows the company's name, logo and color too. The icon on the phone stays the theme's.

A theme's density and menu settings don't apply here. A theme's own icon and
name reach an installed app through its web manifest: copy
`public/manifest.webmanifest` and change those, because a phone needs the rest.

### One app for several companies

For a server with [several tenants](https://github.com/olliefms/olliefms-server/blob/main/docs/operations/tenancy.md),
each at an address of its own. Write `{tenant}` in the setting, and give the app a
wildcard address with the company's name first, such as `*.driver.example.com`:

```sh
docker run -d -p 8081:8080 -e 'OLLIEFMS_SERVER=https://{tenant}.example.com' olliefms-driver
```

Where the office app has each company's own address too, `-e 'OLLIEFMS_OFFICE_APP=https://{tenant}.example.com'` links to it.

`{tenant}` is the first part of the address the driver opened: the app at
`acme.driver.example.com` calls `acme.example.com`, and its security policy lets the
page reach no other server. It works in `OLLIEFMS_IDENTITY_PROVIDER`, `OLLIEFMS_THEME` and the
other settings too. For this:

- The company's name has to be the tenant's slug, and its base URL the address in `OLLIEFMS_SERVER`.
- Your reverse proxy has to pass on the `Host` header as the browser sent it, and hold a
  certificate for `*.driver.example.com`. One for `*.example.com` doesn't cover it. A cache in between must keep
  each host's answers apart.
- On the server (`d34ebec` or later), set `CORS_ORIGINS=https://{tenant}.driver.example.com`, and list the app in
  `IDP_TENANT_CLIENTS_FILE` with `https://{tenant}.driver.example.com/callback` and
  `https://{tenant}.driver.example.com/` instead of running the command in step 1. The command above expects the
  client id `olliefms-driver` there; for another, set `OLLIEFMS_CLIENT_ID`.
- Use a domain of your own, where nobody else can add names.

Sign-ins, alerts and everything kept on the phone belong to one company's address. Someone who drives
for two companies installs the app from both.

When a tenant is suspended or [closed](https://github.com/olliefms/olliefms-server/blob/main/docs/operations/tenancy.md#closing-a-company),
its drivers see that the account is suspended or closed. For a week they can still open what is on the phone, and what they enter waits there. It
is sent after the account opens again, when the app is opened or within 15 minutes if it is on screen.

`{tenant}` has to be the whole first part of the host name in `OLLIEFMS_SERVER`: not `https://fleet-{tenant}.example.com`.

Send only `*.driver.example.com` to the app. It takes the first part of any longer name for a company, so
`driver.example.com` itself, or a hosting provider's own address for the container, would show a sign-in page that
can't work. An IP address or a short name such as `localhost` says "No company goes with this address". If drivers
already use the app at `driver.example.com`, have them install it again from their company's address.

### Without Docker

Run `npm ci && npm run build` with Node 22 or newer, serve `dist/`, and replace
`dist/config.json` with your settings:

```json
{ "server": "https://api.example.com", "clientId": "THE_ID_FROM_STEP_1" }
```

Your web server must also do what the [Caddyfile](../Caddyfile) does: answer any
path that isn't a file with `index.html`, except under `/assets/`, `/themes/`
and `/licenses/`; send `Cache-Control: no-cache` for everything outside
`/assets/`, `sw.js` and `push.js` above all; and send the same
`Content-Security-Policy`, with your server's address in `connect-src` and `img-src`.
`{tenant}` is filled in by the Caddyfile, not by the app: another web server has to do that itself, in both places.

## 3. Add your drivers

Each driver needs an account with the driver role, linked to their driver
record. Do both in the office app: Settings, Users, then the driver's page under
Fleet. Someone whose account isn't linked is told to ask the office.

An owner who also drives can use the app with their own account. It asks only
for a driver's access, so the phone never holds a sign-in to the office's records.

Send drivers the app's address. It takes them through three steps:

1. **Put the app on the phone.** Android offers an Install button. An iPhone has
   none: the app shows how to use Share, then Add to Home Screen.
2. **Sign in.** On an iPhone this has to be done in the app on the Home Screen,
   which doesn't share Safari's sign-in.
3. **Turn on alerts.** An iPhone shows them only for the app on the Home Screen,
   from iOS 16.4. A driver who says no can turn them on later under More.

## What to know

- **No signal.** The app opens without a connection and shows the trips, stop
  details, changes, driver tips, hours left, inspections and alerts it last read, up to seven days old. Arrivals,
  departures, delay reports, "Got it", hours, inspection reports and scanned papers are kept on the phone and sent when the app is
  open and has a connection, each with the time the driver pressed the button. A
  phone doesn't let a closed web app send them. The top of the screen says how
  many are waiting. One limit: a trip that starts by itself when the last one ends
  is started by the server, so its times can be entered once the last departure
  has been sent.
- **Signing in without a second press.** A link to `/sign-in` at the app's address starts the sign-in at once and
  goes on to the first page. The server leads there when its `DRIVER_APP_URL` ends in `/sign-in`, as for its demo.
  Whoever is signed in on the phone stays so until the new sign-in works. If something of theirs isn't sent yet, the
  app says so first: it waits on that phone until they sign in there again.
- **A demo.** The server refuses some things in a demo company, such as alerts and large files. The app passes on
  what the server says about it.
- **Features you don't use.** What the company has
  [switched off](https://github.com/olliefms/olliefms-server/blob/main/docs/operations/feature-switches.md) on the
  server (`e409e0b` or later) is left out of the app: pay statements, receipts, defects, inspections, hours or tips. A
  phone that is open notices when the app next comes into view. What a driver enters until then is refused and
  stays on the phone for them to discard; only a vote on a tip or a "seen" on a defect just goes. An inspection or
  review signed before the switch is still accepted.
- **Papers.** Photos are made smaller on the phone, to at most 2,200 pixels a side,
  usually well under 1 MB a page. PDFs chosen from the phone go as they are. The server's
  `DOCUMENT_MAX_MB` limits one paper with all its pages (the app itself stops at
  25 MB and 50 pages), and a reverse proxy in
  front of the server has to let that much through. The server's own proxy does since `4eb9da4`;
  an older one stops papers over 1 MiB, so update the server. Papers not sent yet are kept
  on the phone with the other entries. A driver can remove a paper for a day.
- **Receipts** become expenses for the office to review. The server finds the truck and
  the trip by the time of entry. It finds neither for a receipt with an earlier date,
  and a lumper receipt goes to the trip of the stop the driver chose. The office's decision comes back as an alert, and
  the driver can send a rejected one again with a better photo or another amount.
  One [paid back outside a statement](https://github.com/olliefms/olliefms-server/blob/main/docs/operations/expenses.md#paid-back-outside-a-statement)
  shows the day, the method and the reference as the office typed them (from [pull request 250](https://github.com/olliefms/olliefms-server/pull/250) on),
  and the driver gets an alert for one made in the last 30 days (from [pull request 251](https://github.com/olliefms/olliefms-server/pull/251) on).
- **Tips.** A driver can leave a tip about a stop for other drivers, such as where the
  gate is, from when the trip is dispatched until 30 days after the visit, and say
  whether someone else's is still right. Drivers don't see who left one; the office
  does, and can correct or hide it. Tips written without signal wait on the phone like
  the rest, but count from when they are sent. Removing one needs a connection.
- **Hours.** A driver can type in the drive, shift and cycle time left on their ELD or
  paper log, and see the server's plan for the trip: breaks, rests and when each stop
  is reached. The app is no ELD and keeps no record of duty status. Hours typed without
  signal count from when they were typed. A server from `bf5e619` on carries them on from the
  truck's positions. The app then says that they are estimated, and the driver can enter the right ones at
  any time. Time parked that the server counts as a rest is named, not asked about. `HOS_FROM_POSITIONS=off` on the server turns this
  off. Set the fleet's 60 or 70 hour cycle on the server
  (its docs/operations/hours-of-service.md).
- **Truck.** A driver seated in a truck can hook and drop its trailers, report a defect
  with photos, confirm the ones already open, and open the permit book. A defect
  reported as not safe to drive takes the truck or trailer out of service at once.
  The app says when the trip calls for a trailer
  that isn't hooked, and can hook it in place of another one. Whatever the driver hooks or drops becomes the trip's
  trailers as well. Hooking one that isn't on record adds it for the office to check. A driver nobody
  has seated in a truck sees none of this: the dispatch of a trip doesn't seat them.
  Without signal these wait on the phone too, but count from when they are sent.
- **Inspection reports (DVIR).** A driver seated in a truck goes through the truck and its trailers, says
  what is wrong with photos, and signs with their typed name. The company chooses its own extra items and
  whether the app asks for a pre-trip and a post-trip report every day, on the server
  (its docs/operations/inspection-reports.md). Nothing is blocked when one is missing. The app asks for a pre-trip
  report at the start of a shift, for a post-trip report from 8 hours after the pre-trip, and for the next pre-trip
  from 8 hours after the post-trip. It goes by what this driver signed on this truck, so both drivers of a team are asked. Before driving, the
  driver reads and signs the last report that lists a defect, and again when a repair on it has been signed off.
  A report signed without signal counts from when it was signed, for up to 30 days; one begun and not signed is
  dropped 12 hours after its last answer. If the server refuses a trailer that was never hooked, the driver can send the report
  without it. Any other refused report can be changed and signed again. A defect marked "Gone" stays open until the office closes it, and is named in the report's notes. The last 25
  reports the driver signed open without signal; their photos and the PDF need a connection.
- **Permit book.** The app keeps every page of it on the phone, so it opens without
  signal at a roadside inspection. That can include the driver's own papers. For a truck
  [leased to a carrier](https://github.com/olliefms/olliefms-server/blob/main/docs/operations/leases.md), it also shows the carrier and the lease's papers
  (from [pull request 246](https://github.com/olliefms/olliefms-server/pull/246) on). The pages
  go when the driver signs out or the paper leaves the book.
- **License and medical card.** The driver sees what the office has on file and when it runs
  out, but not the license number, and the page isn't kept on the phone. Reminders are, with the other alerts, until sign-out. A reminder on the
  lock screen opens this page, with server `541a2fb` or later.
- **Corrections.** A time that reaches the server late doesn't replace one that
  somebody entered meanwhile. The driver is told, and can send it again or drop it.
- **Location.** The app never reads the phone's location. Automatic arrivals come
  from the truck's tablet or telematics.
- **Changes to a trip.** The app shows what the office changed since the driver last pressed
  "Got it", old beside new (notes and the order of stops only as they are now), and the office sees on the trip who has pressed it. It is a tap,
  not proof that the driver read it. A press without signal is sent later, and covers only what
  was on the screen: a change made meanwhile asks again. The server decides what counts as a
  change (its docs/operations/trips.md).
- **Signing out** removes everything from the phone except the company's name, colors and logo address and the choice of light or dark, and warns first if something
  isn't sent. If a sign-in ends by itself, unsent entries stay on the phone and go
  out when the same driver signs in again. Its alerts go on until another person signs in there.
- **Alerts.** While the app is open, a new alert also comes up over its menu. If the phone's alerts stop, for
  example because the push service dropped the phone, the app turns them on again the next time it is opened, also
  when the phone was taken off the driver's list of devices in the office app. To stop them for good, turn them off
  under More on the phone, or sign out. Where the phone took the permission away, the app says so on its first page.
  More says when an alert last reached the phone, and its "Test" shows one without the server. If a test stays away, the
  phone's own settings hide alerts.
- **Late alerts on Android.** Android can keep the browser asleep, and alerts then come only once it is opened, also for
  the installed app, which gets them through the browser it was installed with. Set that browser's battery use to
  Unrestricted: phone Settings, Apps, the browser, Battery. The app says so where alerts are turned on.
- **Brave.** It comes with push turned off, and alerts can't be turned on until the driver turns on "Use Google services
  for push messaging" in Brave's privacy settings (`brave://settings/privacy` on a computer) and restarts it. The app says so. Chrome needs
  no such change.
- **Pay.** Alerts about pay and receipts say the amount, also on the lock screen.
  The app keeps nothing about pay on the phone, except receipts that aren't sent yet.
- **Per diem and days away.** With a server that pays
  [per diem](https://github.com/olliefms/olliefms-server/blob/main/docs/operations/per-diem.md) (`970dbe4` or later),
  a statement shows tax-free per diem on its own, apart from any over the IRS limit, which is taxable. Where the company pays it out of a fixed total
  (from [pull request 219](https://github.com/olliefms/olliefms-server/pull/219) on), the statement shows the pay for the trips, less the per diem, and then the per diem added back. Whether a driver
  joins, where they may choose, is recorded by the office, not in the app. Once a driver has days away, Pay lists them for
  this year and last, with the year's PDF, which an owner-operator can use for their taxes. The server counts days only while someone at the company is paid per diem, and only for a driver
  with a home place, so the first year is seldom a whole one. With a server that has
  [pull request 212](https://github.com/olliefms/olliefms-server/pull/212), the page names the dates that weren't
  counted, where days may be missing, and a company driver's PDF is a record of days without amounts. Drivers can't change days: only the office can.
- **Bonuses.** With a server that pays [bonuses](https://github.com/olliefms/olliefms-server/blob/main/docs/operations/bonuses.md)
  (from [pull request 221](https://github.com/olliefms/olliefms-server/pull/221) on), Pay shows a driver where they stand on each bonus they are in, the
  stops and trips that counted against them, what the office excused, and what it decided, with its reasons. Drivers read a
  bonus's name, description and reasons as the office typed them. From
  [pull request 231](https://github.com/olliefms/olliefms-server/pull/231) on, that includes bonuses by the pay period, with
  set amounts for the share of it that counts. A missed target that looks back over so many days shows the dates that count
  and the day the driver is clear again. Nothing shows for a driver without a bonus, or where `driver_pay` is off.
- **Updating.** Update the server first, then the app. Open apps offer a reload.

| What you see                                           | Likely cause                                                                                                                 |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| "The sign-in page could not be opened"                 | The server can't be reached, the app's address isn't in its `CORS_ORIGINS`, or its `PUBLIC_BASE_URL` isn't its https address |
| "This server doesn't know the app that sent you here." | `OLLIEFMS_CLIENT_ID` isn't the client id from step 1                                                                         |
| The server says the redirect address isn't valid       | It isn't exactly the app's address followed by `/callback`                                                                   |
| "Your company hasn't turned phone alerts on."          | `VAPID_SUBJECT` isn't set on the server                                                                                      |
| "This app is for drivers"                              | The account isn't linked to a driver record                                                                                  |
