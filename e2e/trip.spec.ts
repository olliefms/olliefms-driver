import { expect, test } from "@playwright/test";
import { at, driverWithTrip, office, signIn } from "./people.js";
import { SERVER } from "./setup.js";

const SOON = { timeout: 15_000 };

test("a driver runs a trip from the first arrival to the last departure", async ({ page }) => {
  const world = await driverWithTrip();
  await signIn(page, world.username);
  await expect(page.getByRole("heading", { name: `Ridgeway ${world.tag}` })).toBeVisible();
  await expect(page.getByText("Keep the reefer at 34.")).toBeVisible();
  await expect(page.getByText(`Trip T-${world.tag}, truck 12-${world.tag}`)).toBeVisible();

  await page.getByRole("button", { name: "Arrive", exact: true }).click();
  const depart = page.getByRole("button", { name: "Depart", exact: true });
  await expect(depart).toBeDisabled(); // a second tap must not say that the truck has left
  await expect(page.getByText("All sent")).toBeVisible();
  expect((await world.read()).stops[0].actualArrival).toBeTruthy();
  await depart.click();

  await expect(page.getByRole("heading", { name: `Halden ${world.tag}` })).toBeVisible();
  await expect(page.getByText("Check in at the north gate.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Call" })).toHaveAttribute("href", "tel:9015550117");
  await page.getByRole("button", { name: "Arrive", exact: true }).click();
  await page.getByRole("button", { name: "Depart, finish trip" }).click();
  await expect(page.getByRole("heading", { name: "No trip yet" })).toBeVisible();
  await expect.poll(async () => (await world.read()).status).toBe("delivered");
});

test("what was pressed is taken back with Undo", async ({ page }) => {
  const world = await driverWithTrip();
  await signIn(page, world.username);
  await page.getByRole("button", { name: "Arrive", exact: true }).click();
  await expect.poll(async () => (await world.read()).stops[0].actualArrival).toBeTruthy();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("button", { name: "Arrive", exact: true })).toBeVisible();
  await expect.poll(async () => (await world.read()).stops[0].actualArrival).toBeNull();
});

test("a time is corrected on the stop's page", async ({ page }) => {
  const world = await driverWithTrip();
  await signIn(page, world.username);
  await page.getByRole("button", { name: "Arrive", exact: true }).click();
  await expect.poll(async () => (await world.read()).stops[0].actualArrival).toBeTruthy();
  const was = Date.parse((await world.read()).stops[0].actualArrival);
  await page.getByRole("link", { name: /Ridgeway.*Here/ }).click();
  await page.getByRole("link", { name: /^Arrived/ }).click();
  await page.getByRole("button", { name: "−15 minutes" }).click();
  await page.getByRole("button", { name: "Save time" }).click();
  await expect
    .poll(async () => was - Date.parse((await world.read()).stops[0].actualArrival))
    .toBeGreaterThan(14 * 60_000);
});

test("without signal, times are kept through a restart and sent in order later", async ({
  page,
  context,
}) => {
  const world = await driverWithTrip();
  await signIn(page, world.username);
  await expect(page.getByRole("button", { name: "Arrive", exact: true })).toBeVisible();
  // The app is on the phone and its copy written before the signal goes.
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect(page.getByRole("button", { name: "Arrive", exact: true })).toBeVisible();
  await page.waitForTimeout(4_000);
  await context.setOffline(true);
  await page.getByRole("button", { name: "Arrive", exact: true }).click();
  await page.getByRole("button", { name: "Depart", exact: true }).click();
  await expect(page.getByText("2 waiting to send")).toBeVisible();
  // A phone's storage can be slow to answer after a restart.
  await page.addInitScript(() => {
    const ready = Date.now() + 1_500;
    const was = Object.getOwnPropertyDescriptor(IDBTransaction.prototype, "oncomplete") as PropertyDescriptor;
    Object.defineProperty(IDBTransaction.prototype, "oncomplete", {
      ...was,
      set(act: () => void) {
        was.set?.call(this, () => setTimeout(act, Math.max(0, ready - Date.now())));
      },
    });
  });
  await page.reload();
  await expect(page.getByRole("heading", { name: `Halden ${world.tag}` })).toBeVisible(SOON);
  await expect(page.getByText("2 waiting to send")).toBeVisible();
  expect((await world.read()).stops[0].actualArrival).toBeNull();
  await context.setOffline(false);
  await expect(page.getByText("All sent")).toBeVisible(SOON);
  const [first] = (await world.read()).stops;
  expect(first.actualArrival).toBeTruthy();
  expect(first.actualDeparture).toBeTruthy();
});

test("what is pressed the moment before the app closes is not lost", async ({ page, context }) => {
  const world = await driverWithTrip();
  await signIn(page, world.username);
  await expect(page.getByRole("button", { name: "Arrive", exact: true })).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect(page.getByRole("button", { name: "Arrive", exact: true })).toBeVisible();
  await page.waitForTimeout(4_000);
  await context.setOffline(true);
  // The app is closed as soon as the screen has changed, before the phone's storage has answered.
  const pressAndClose = (name: string, then: string) =>
    page.evaluate(
      ([name, then]) => {
        IDBFactory.prototype.open = () => ({}) as IDBOpenDBRequest;
        new MutationObserver(() => {
          if (document.body.textContent.includes(then as string)) location.reload();
        }).observe(document.body, { childList: true, subtree: true, characterData: true });
        const all = [...document.querySelectorAll("button")];
        all.find((one) => one.textContent === name)?.click();
      },
      [name, then],
    );
  await pressAndClose("Arrive", "1 waiting to send");
  await expect(page.getByRole("button", { name: "Depart", exact: true })).toBeVisible(SOON);
  await expect(page.getByText("1 waiting to send")).toBeVisible();

  await expect(page.getByRole("button", { name: "Depart", exact: true })).toBeEnabled();
  await pressAndClose("Depart", "2 waiting to send");
  await expect(page.getByRole("heading", { name: `Halden ${world.tag}` })).toBeVisible(SOON);
  await expect(page.getByText("2 waiting to send")).toBeVisible();
  expect((await world.read()).stops[0].actualArrival).toBeNull();
  await context.setOffline(false);
  await expect(page.getByText("All sent")).toBeVisible(SOON);
  const [first] = (await world.read()).stops;
  expect(first.actualArrival).toBeTruthy();
  expect(first.actualDeparture).toBeTruthy();
});

test("a time the server turns down waits for the driver, and is never lost silently", async ({
  page,
  context,
}) => {
  const world = await driverWithTrip();
  await signIn(page, world.username);
  await expect(page.getByRole("button", { name: "Arrive", exact: true })).toBeVisible();
  await context.setOffline(true);
  await page.getByRole("button", { name: "Arrive", exact: true }).click();
  await office("PUT", `trips/${world.trip.id}/cancellation`, { reason: "customer_cancelled" });
  await context.setOffline(false);
  await page.getByRole("link", { name: "1 not accepted" }).click(SOON);
  await expect(page.getByRole("region", { name: "Entries" })).toContainText("Arrived");
  await page.getByRole("button", { name: "Discard" }).click();
  await page.getByRole("button", { name: "Discard" }).click();
  await expect(page.getByText("Everything is sent.")).toBeVisible();
});

test("a delay reaches dispatch with its reason and new ETA", async ({ page }) => {
  const world = await driverWithTrip();
  await signIn(page, world.username);
  await page.getByRole("link", { name: "Delayed" }).click();
  await page.getByRole("radio", { name: "Weather" }).check();
  await page.getByRole("button", { name: "+1 h" }).click();
  await expect(page.getByLabel("New ETA")).toContainText(/\dh.* after/);
  await page.getByLabel("Note").fill("Ice on 65");
  await page.getByRole("button", { name: "Send to dispatch" }).click();
  await expect(page.getByText("ETA", { exact: true })).toBeVisible();
  await expect
    .poll(async () => (await office("GET", `check-calls?tripId=${world.trip.id}`)).items[0])
    .toMatchObject({ status: "delayed", delayReason: "weather", notes: "Ice on 65" });
  expect((await world.read()).stops[0].eta).toBeTruthy();
  // Late is the server's word.
  await expect(page.getByLabel("The stop ahead")).toContainText(/\dh.* late/);
});

test("an added and a moved stop show old beside new until the driver has read them", async ({ page }) => {
  const world = await driverWithTrip();
  await signIn(page, world.username);
  await expect(page.getByRole("button", { name: "Arrive", exact: true })).toBeVisible();
  const { stops } = await world.read();
  await office("PATCH", `trips/${world.trip.id}`, {
    stops: [
      { id: stops[0].id },
      world.stop(world.tolliver.id, 5),
      { id: stops[1].id, ...world.stop(world.halden.id, 30, { notes: "Dock 14." }) },
    ],
  });
  await page.getByRole("link", { name: /2 changes/ }).click(SOON);
  await expect(page.getByRole("main").getByText(`Tolliver ${world.tag}`)).toBeVisible();
  await expect(page.getByText("Moved")).toBeVisible();
  await expect(page.locator("s")).toHaveCount(1);
  await page.getByRole("button", { name: "Got it" }).click();
  await expect(page.getByRole("heading", { name: `Ridgeway ${world.tag}` })).toBeVisible();
  await expect(page.getByRole("link", { name: /2 changes/ })).toBeHidden();
});

test("a stop taken off the trip is named with the time it had there", async ({ page }) => {
  const world = await driverWithTrip();
  await signIn(page, world.username);
  await expect(page.getByRole("button", { name: "Arrive", exact: true })).toBeVisible();
  const [first] = (await world.read()).stops;
  await office("PATCH", `trips/${world.trip.id}`, { stops: [{ id: first.id }] });
  await page
    .getByRole("main")
    .getByRole("link", { name: /Removed/ })
    .click(SOON);
  const changes = page.getByRole("region", { name: "Changes" });
  await expect(changes).toContainText(`Halden ${world.tag}`);
  // Memphis, though the stop that is left is in Louisville.
  await expect(changes.locator("s")).toHaveText(/ C[SD]T$/);
});

test("Got it reaches dispatch once there is signal, and not for a change made meanwhile", async ({
  page,
  context,
}) => {
  const world = await driverWithTrip();
  await signIn(page, world.username);
  await expect(page.getByRole("button", { name: "Arrive", exact: true })).toBeVisible();
  const notes = (words: string) => office("PATCH", `trips/${world.trip.id}`, { notes: words });
  const waits = async () => (await world.read()).confirmations[0].waiting?.changes.length ?? 0;
  await notes("Keep the reefer at 36.");
  expect(await waits()).toBe(1);
  await page.getByRole("link", { name: /Trip notes/ }).click(SOON);
  await expect(page.getByText("Keep the reefer at 36.")).toBeVisible();
  await context.setOffline(true);
  await page.getByRole("button", { name: "Got it" }).click();
  await expect(page.getByText("1 waiting to send")).toBeVisible();
  await expect(page.getByRole("link", { name: /Trip notes/ })).toBeHidden();
  await notes("Keep the reefer at 38.");
  await context.setOffline(false);
  await expect(page.getByText("All sent")).toBeVisible(SOON);
  expect((await world.read()).confirmations[0].confirmed.version).toBe(2);
  await page.getByRole("link", { name: /Trip notes/ }).click(SOON);
  await expect(page.getByText("Keep the reefer at 38.")).toBeVisible();
  await page.getByRole("button", { name: "Got it" }).click();
  await expect.poll(waits, SOON).toBe(0);
});

test("Got it is said to what was on the screen, and a second tap presses nothing else", async ({ page }) => {
  const world = await driverWithTrip();
  await signIn(page, world.username);
  await expect(page.getByRole("button", { name: "Arrive", exact: true })).toBeVisible();
  await office("PATCH", `trips/${world.trip.id}`, { notes: "First" });
  await page.getByRole("link", { name: /Trip notes/ }).click(SOON);
  await expect(page.getByText("First")).toBeVisible();
  const read = page.waitForResponse((one) => one.url().endsWith("/v1/me/trip-changes") && one.ok(), SOON);
  await office("PATCH", `trips/${world.trip.id}`, { notes: "Second" });
  expect((await (await read).json()).items[0].version).toBe(3);
  await expect(page.getByText("First")).toBeVisible();
  const box = await page.getByRole("button", { name: "Got it" }).boundingBox();
  if (!box) throw new Error("no button");
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.click(x, y);
  await page.waitForTimeout(150);
  await page.mouse.click(x, y);
  await expect.poll(async () => (await world.read()).confirmations[0].confirmed?.version, SOON).toBe(2);
  await expect(page.getByRole("link", { name: /Trip notes/ })).toBeVisible(SOON);
  expect((await world.read()).stops[0].actualArrival).toBeNull();
});

test("a trip given to somebody else can still be read about and confirmed", async ({ page }) => {
  const world = await driverWithTrip();
  await signIn(page, world.username);
  await expect(page.getByRole("button", { name: "Arrive", exact: true })).toBeVisible();
  const other = await driverWithTrip({ dispatched: false });
  await office("PATCH", `trips/${world.trip.id}`, { driverId: other.driver.id });
  await expect(page.getByRole("link", { name: `Trip T-${world.tag} no longer yours` })).toBeVisible(SOON);
  // As a tap on the alert does.
  await page.goto(`/open?path=/trips/${world.trip.id}`);
  await expect(page.getByRole("heading", { name: `Trip T-${world.tag} no longer yours` })).toBeVisible();
  await page.getByRole("button", { name: "Got it" }).click();
  await expect(page.getByRole("heading", { name: "No trip yet" })).toBeVisible();
  await expect(page.getByText("All sent")).toBeVisible(SOON);
  await expect(page.getByRole("main").getByRole("link", { name: /no longer yours/ })).toBeHidden();
});

test("a canceled trip says so, and an alert opens it", async ({ page }) => {
  const world = await driverWithTrip();
  await signIn(page, world.username);
  await expect(page.getByRole("button", { name: "Arrive", exact: true })).toBeVisible();
  await office("PUT", `trips/${world.trip.id}/cancellation`, { reason: "customer_cancelled" });
  await page.getByRole("link", { name: `Trip T-${world.tag} canceled` }).click(SOON);
  await page.getByRole("button", { name: "Got it" }).click();
  await expect(page.getByRole("heading", { name: "No trip yet" })).toBeVisible();
  await page.getByRole("link", { name: /^Alerts/ }).click();
  await page
    .getByRole("link", { name: /changed/ })
    .first()
    .click();
  await expect(page.getByText(/canceled/).first()).toBeVisible();
});

test("a trip still being planned is under Next, with nothing to press", async ({ page }) => {
  const world = await driverWithTrip({ dispatched: false });
  await signIn(page, world.username);
  await expect(page.getByRole("heading", { name: "No trip yet" })).toBeVisible();
  await page.getByRole("link", { name: /Louisville to Memphis/ }).click();
  await expect(page.getByText(/not dispatched/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Arrive", exact: true })).toBeHidden();
  await office("PUT", `trips/${world.trip.id}/dispatch`);
  await expect(page.getByRole("button", { name: "Arrive", exact: true })).toBeVisible(SOON);
});

test("an owner who drives gets their own trips and none of the office", async ({ page }) => {
  const [mine, other] = await Promise.all([driverWithTrip({ role: "owner" }), driverWithTrip()]);
  await signIn(page, mine.username);
  await expect(page.getByRole("heading", { name: `Ridgeway ${mine.tag}` })).toBeVisible();
  await expect(page.getByText(other.tag)).toHaveCount(0);
  const scopes = await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.startsWith("olliefms-driver.me:")) ?? "";
    return JSON.parse(localStorage.getItem(key) ?? "{}").me.scopes as string[];
  });
  expect(scopes.filter((scope) => !/:self$|me:|notifications:/.test(scope))).toEqual([]);
});

test("times are shown on the stop's clock", async ({ page }) => {
  const world = await driverWithTrip();
  await office("PATCH", `trips/${world.trip.id}/stops/${(await world.read()).stops[0].id}`, { eta: at(2) });
  await signIn(page, world.username);
  // Louisville is on Eastern time, which the browser of these tests is not.
  await expect(page.getByText(/ E[SD]T/).first()).toBeVisible();
});

test("without signal, Undo leaves nothing to send", async ({ page, context }) => {
  const world = await driverWithTrip();
  await signIn(page, world.username);
  const arrive = page.getByRole("button", { name: "Arrive", exact: true });
  await expect(arrive).toBeVisible();
  await context.setOffline(true);
  await arrive.click();
  await expect(page.getByText("1 waiting to send")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("No signal")).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByText("All sent")).toBeVisible(SOON);
  expect((await world.read()).stops[0]).toMatchObject({ actualArrival: null, geofencePaused: false });
});

test("a time that someone else entered first is kept until the driver says otherwise", async ({
  page,
  context,
}) => {
  const world = await driverWithTrip();
  await signIn(page, world.username);
  await expect(page.getByRole("button", { name: "Arrive", exact: true })).toBeVisible();
  await context.setOffline(true);
  await page.getByRole("button", { name: "Arrive", exact: true }).click();
  const path = `trips/${world.trip.id}/stops/${(await world.read()).stops[0].id}`;
  const theirs = at(-0.5);
  await office("PATCH", path, { actualArrival: theirs });
  await context.setOffline(false);
  await page.getByRole("link", { name: "1 not accepted" }).click(SOON);
  await expect(page.getByText(/Someone else has entered/)).toBeVisible();
  await page.getByRole("link", { name: "More" }).click();
  await page.getByRole("link", { name: "About" }).click();
  await page.getByRole("link", { name: "Back" }).click();
  await page.getByRole("link", { name: /Not sent yet/ }).click();
  await page.getByRole("button", { name: "Send again" }).click();
  await expect(page.getByText("Everything is sent.")).toBeVisible();
  const { actualArrival } = (await world.read()).stops[0];
  expect(Date.parse(actualArrival) - Date.parse(theirs)).toBeGreaterThan(20 * 60_000);
});

test("a time entered by mistake is cleared on the stop's page", async ({ page }) => {
  const world = await driverWithTrip();
  await signIn(page, world.username);
  await page.getByRole("button", { name: "Arrive", exact: true }).click();
  await expect.poll(async () => (await world.read()).stops[0].actualArrival).toBeTruthy();
  await page.getByRole("link", { name: /Ridgeway.*Here/ }).click();
  await page.getByRole("link", { name: /^Arrived/ }).click();
  await page.getByRole("button", { name: "Clear time" }).click();
  await expect.poll(async () => (await world.read()).stops[0].actualArrival).toBeNull();
});

test("a tip left without signal reaches the next driver, who can doubt it", async ({
  page,
  context,
  browser,
}) => {
  const world = await driverWithTrip();
  await signIn(page, world.username);
  await page
    .getByRole("link", { name: /Ridgeway/ })
    .first()
    .click();
  await context.setOffline(true);
  await page.getByRole("link", { name: /Tip for other drivers/ }).click();
  await page.getByRole("radio", { name: "Overnight parking" }).check();
  await page.getByRole("radio", { name: "Ask first" }).check();
  await page.getByLabel("Details").fill("Lot closes at 10");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(
    page.getByRole("link", { name: /Ask first. Lot closes at 10.*Waiting to send/ }),
  ).toBeVisible();
  await context.setOffline(false);
  const mine = page.getByRole("button", { name: /Ask first. Lot closes at 10/ });
  await expect(mine).toBeVisible({ timeout: 15_000 });
  await mine.click();
  await expect(page.getByRole("button", { name: "Remove" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Still right" })).toBeHidden();

  const other = await driverWithTrip();
  await office("PATCH", `trips/${other.trip.id}`, {
    stops: [{ kind: "relay", facilityId: world.ridgeway.id, appointmentStart: new Date().toISOString() }],
  });
  const theirs = await (await browser.newContext()).newPage();
  await signIn(theirs, other.username);
  await theirs
    .getByRole("link", { name: /Ridgeway/ })
    .first()
    .click();
  await theirs.getByRole("button", { name: /Ask first. Lot closes at 10/ }).click();
  await theirs.getByRole("button", { name: "Out of date" }).click();
  await expect(theirs.getByRole("button", { name: "Out of date" })).toHaveAttribute("aria-pressed", "true");
  const find = async () => (await office("GET", `facility-tips?facilityId=${world.ridgeway.id}`)).items[0];
  await expect.poll(async () => (await find()).reports).toBe(1);
  await expect(theirs.getByText(/Some drivers disagree/)).toBeVisible();

  await page.getByRole("button", { name: "Remove" }).click();
  await page.getByRole("button", { name: "Remove" }).click();
  await expect(mine).toBeHidden();
});

test("a closed company's driver is told, loses nothing, and goes on when it opens again", async ({
  page,
}) => {
  const world = await driverWithTrip();
  await page.clock.install();
  await signIn(page, world.username);
  await expect(page.getByRole("button", { name: "Arrive", exact: true })).toBeVisible();
  // The copy of what was read is written.
  await page.waitForTimeout(4_000);
  const headers = { "access-control-allow-origin": "*" };
  const asked: string[] = [];
  let reached = 0;
  await page.route(`${SERVER}/v1/**`, async (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === "/v1/brand") return route.continue();
    if (pathname === "/v1/me") {
      reached++;
      const response = await route.fetch();
      const company = { status: "closed", closing: null, accountUrl: null };
      return route.fulfill({ response, json: { ...(await response.json()), company } });
    }
    asked.push(pathname);
    await route.fulfill({
      status: 403,
      headers,
      json: { type: "https://olliefms.org/problems/company-closed", status: 403, title: "Company Closed" },
    });
  });
  // The first thing sent finds out.
  await page.getByRole("button", { name: "Arrive", exact: true }).click();
  await expect(page.getByText("Your company's account is closed.")).toBeVisible();
  await expect(page.getByText("1 waiting to send")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Your company's account is closed.")).toBeVisible();
  await expect(page.getByRole("heading", { name: `Ridgeway ${world.tag}` })).toBeVisible();
  // What was on its way when it was found out may still arrive.
  await page.waitForTimeout(1_000);
  const before = asked.length;
  await page.getByRole("button", { name: "Depart", exact: true }).click();
  await expect(page.getByText("2 waiting to send")).toBeVisible();
  await page.waitForTimeout(8_000);
  expect(asked.slice(before)).toEqual([]);
  const checks = reached;
  await page.getByRole("button", { name: "Check again" }).click();
  await expect.poll(() => reached).toBe(checks + 1);
  await expect(page.getByText("2 waiting to send")).toBeVisible();
  await expect(page.getByRole("button", { name: "Check again" })).toBeEnabled();
  await page.unroute(`${SERVER}/v1/**`);
  // By itself, with the app left on screen.
  const alerts = page.waitForRequest(`${SERVER}/v1/notifications/stream`);
  const trips = page.waitForRequest(/\/v1\/trips\?/);
  await page.clock.fastForward("16:00");
  await Promise.all([alerts, trips]);
  await expect(page.getByText("All sent")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("Your company's account is closed.")).toHaveCount(0);
  const [first] = (await world.read()).stops;
  expect(first.actualArrival).toBeTruthy();
  expect(first.actualDeparture).toBeTruthy();
});

test("a suspended company's driver is told, and what was entered is sent when it is back", async ({
  page,
}) => {
  const world = await driverWithTrip();
  await signIn(page, world.username);
  await expect(page.getByRole("button", { name: "Arrive", exact: true })).toBeVisible();
  // The copy of what was read is written.
  await page.waitForTimeout(4_000);
  let asked: string[] = [];
  await page.route(`${SERVER}/**`, async (route) => {
    asked.push(new URL(route.request().url()).pathname);
    await route.fulfill({
      status: 403,
      headers: { "access-control-allow-origin": "*" },
      json: {
        type: "https://olliefms.org/problems/tenant-suspended",
        status: 403,
        title: "Tenant Suspended",
      },
    });
  });
  await page.getByRole("button", { name: "Arrive", exact: true }).click();
  await expect(page.getByText("Your company's account is suspended.")).toBeVisible();
  // The sign-in runs out meanwhile, which only the server can renew.
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((name) => name.startsWith("olliefms-driver.tokens:")) ?? "";
    localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage[key]), expires_at: 1 }));
  });
  await page.reload();
  await expect(page.getByText("Your company's account is suspended.")).toBeVisible();
  await expect(page.getByRole("heading", { name: `Ridgeway ${world.tag}` })).toBeVisible();
  await expect(page.getByText("1 waiting to send")).toBeVisible();
  await page.waitForTimeout(3_000);
  asked = [];
  await page.getByRole("button", { name: "Check again" }).click();
  await expect.poll(() => asked).toEqual(["/v1/brand"]);
  await expect(page.getByRole("button", { name: "Check again" })).toBeEnabled();
  await page.unroute(`${SERVER}/**`);
  await page.getByRole("button", { name: "Check again" }).click();
  await expect(page.getByText("All sent")).toBeVisible(SOON);
  await expect(page.getByText("Your company's account is suspended.")).toHaveCount(0);
  expect((await world.read()).stops[0].actualArrival).toBeTruthy();
});
