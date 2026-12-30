import { expect, test } from "@playwright/test";
import { at, driverWithTrip, office, signIn } from "./people.js";
import { SERVER } from "./setup.js";

const SOON = { timeout: 15_000 };

test("hours are entered without signal, and the trip is planned with them", async ({ page, context }) => {
  const world = await driverWithTrip();
  await signIn(page, world.username);
  await page.getByRole("link", { name: "More" }).click();
  await page.getByRole("link", { name: "Hours" }).click();
  await expect(page.getByText("No hours entered yet.")).toBeVisible();
  await page.getByRole("link", { name: "Enter hours" }).click();
  await expect(page.getByRole("heading", { name: "Hours left on your log" })).toBeVisible();
  await context.setOffline(true);
  await page.getByLabel("Drive, hours").fill("12");
  await page.getByLabel("Shift, hours").fill("9");
  await page.getByLabel("Shift, minutes").fill("30");
  await page.getByLabel("Cycle, hours").fill("41");
  await page.getByRole("radio", { name: "On duty" }).check();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("alert")).toHaveText("Check drive.");
  await page.getByLabel("Drive, hours").fill("7");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("9h 30m")).toBeVisible();
  await expect(page.getByText("1 waiting to send")).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByText("All sent")).toBeVisible(SOON);
  const { items } = await office("GET", `hos/hours?driverId=${world.driver.id}`);
  expect(items).toHaveLength(1);
  expect(items[0]).toMatchObject({
    status: "on_duty",
    driveMinutes: 420,
    windowMinutes: 570,
    cycleMinutes: 2_460,
  });
  await expect(page.getByRole("heading", { name: /^Plan for trip/ })).toBeVisible(SOON);
  await page.getByRole("link", { name: "Trip", exact: true }).click();
  await expect(page.getByRole("link", { name: /Hours.*drive/ })).toBeVisible();
});

test("a rest entered before is never taken for the one that begins now", async ({ page, context }) => {
  const world = await driverWithTrip();
  await office("POST", "hos/hours", {
    driverId: world.driver.id,
    status: "off_duty",
    asOf: at(-20),
    driveMinutes: 660,
    windowMinutes: 840,
    cycleMinutes: 2_000,
    restingSince: at(-24),
  });
  await page.clock.install();
  await signIn(page, world.username);
  await page.getByRole("link", { name: /^Hours/ }).click();
  await expect(page.getByText("33h 20m")).toBeVisible(SOON);
  await page.getByRole("link", { name: "Update" }).click();
  const fill = async () => {
    await page.getByLabel("Drive, hours").fill("1");
    await page.getByLabel("Drive, minutes").fill("30");
    await page.getByLabel("Shift, hours").fill("3");
    await page.getByLabel("Cycle, hours").fill("10");
    await page.getByRole("radio", { name: "Off duty" }).check();
  };
  await fill();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("alert")).toHaveText("Enter when your rest began.");
  await expect(page.getByLabel(/^Since/)).toBeFocused();
  // Left lying, the clocks on the log have run on.
  await page.clock.fastForward("16:00");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("alert")).toContainText("Check your log again");
  await expect(page.getByLabel("Drive, hours")).toHaveValue("");
  await page.clock.setSystemTime(new Date());
  await fill();
  await page.getByRole("button", { name: "Now" }).click();
  // An earlier plan must not stand for hours it doesn't know.
  await context.setOffline(true);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("1h 30m")).toBeVisible();
  await expect(page.getByRole("heading", { name: /^Plan for trip/ })).toBeHidden();
  await context.setOffline(false);
  await expect(page.getByText("All sent")).toBeVisible(SOON);
  const { items } = await office("GET", `hos/hours?driverId=${world.driver.id}`);
  const last = items.find((one: { driveMinutes: number }) => one.driveMinutes === 90);
  expect(Date.parse(last.asOf) - Date.parse(last.restingSince)).toBeLessThan(60_000);
});

test("a rest that was broken by driving is said to be, until it is entered right", async ({ page }) => {
  const world = await driverWithTrip();
  const old = at(-10);
  await office("POST", "hos/hours", {
    driverId: world.driver.id,
    status: "off_duty",
    asOf: at(-1),
    driveMinutes: 300,
    windowMinutes: 400,
    cycleMinutes: 2_000,
    restingSince: old,
  });
  const parked: { from: string; to: string }[] = [];
  // The server these tests run against is from before it could tell.
  await page.route(`${SERVER}/v1/hos/available**`, async (route) => {
    const response = await route.fetch();
    const { items, ...rest } = await response.json();
    const told = items.map((one: { entered: { restingSince: string | null } | null }) => ({
      ...one,
      estimate: { seenAt: at(0), rests: parked },
      restBroken: !!one.entered?.restingSince && Date.parse(one.entered.restingSince) === Date.parse(old),
    }));
    await route.fulfill({ response, json: { ...rest, items: told } });
  });
  await signIn(page, world.username);
  await page.getByRole("link", { name: /^Hours/ }).click();
  const broken = page.getByText("Driving or work since that rest began.");
  await expect(broken).toBeVisible();
  await expect(page.getByText("From your truck")).toBeVisible();
  await page.getByRole("link", { name: "Update" }).click();
  await page.getByLabel("Drive, hours").fill("5");
  await page.getByLabel("Shift, hours").fill("6");
  await page.getByLabel("Cycle, hours").fill("30");
  await page.getByRole("radio", { name: "Off duty" }).check();
  await expect(page.getByLabel(/^Since/)).toHaveValue("");
  await page.getByRole("button", { name: "Now" }).click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("All sent")).toBeVisible(SOON);
  await expect(page.getByRole("region", { name: "Hours left" })).toBeVisible();
  await expect(broken).toBeHidden();
  // A night parked since.
  parked.push({ from: at(-12), to: at(-1) });
  await page.reload();
  await expect(page.getByText(/^Parked .* to .*, counted as rest\.$/)).toBeVisible();
  await page.getByRole("link", { name: "Trip", exact: true }).click();
  await expect(page.getByRole("link", { name: /^Hours.*Estimated/ })).toBeVisible();
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("a stop that may be reached after its appointment is neither late nor on time", async ({ page }) => {
  const world = await driverWithTrip();
  const first = (await world.read()).stops[0];
  const eta = new Date(Date.parse(first.appointmentStart) + 45 * 60_000).toISOString();
  await office("PATCH", `trips/${world.trip.id}/stops/${first.id}`, { eta });
  await office("POST", "hos/hours", {
    driverId: world.driver.id,
    status: "on_duty",
    asOf: at(0),
    driveMinutes: 600,
    windowMinutes: 700,
    cycleMinutes: 2_000,
  });
  // The server these tests run against is from before a customer could allow it.
  await page.route(
    (url) => url.pathname === "/v1/trips",
    async (route) => {
      const response = await route.fetch();
      const { items, ...rest } = await response.json();
      for (const { stops } of items) for (const stop of stops) stop.runningLateMinutes = null;
      await route.fulfill({ response, json: { ...rest, items } });
    },
  );
  await page.route(/\/hours-plan/, async (route) => {
    const response = await route.fetch();
    const plan = await response.json();
    for (const stop of plan.stops) stop.lateMinutes = 0;
    plan.stops[0].arriveAt = eta;
    await route.fulfill({ response, json: { ...plan, verdict: "on_time" } });
  });
  await signIn(page, world.username);
  const ahead = page.getByLabel("The stop ahead");
  await expect(ahead).toContainText("45 min after");
  await expect(ahead).not.toContainText(/late|on time/i);
  await page.getByRole("link", { name: /^Hours/ }).click();
  const plan = page.getByRole("region", { name: /^Plan for trip/ });
  await expect(plan).toContainText("45 min after", SOON);
  await expect(plan.getByText(/^(On time|Late)$/)).toBeHidden();
});
