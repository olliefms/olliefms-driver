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
  await expect(page.getByRole("alert")).toContainText("Read your log again");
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

test("one press says whether the driver was off duty while the truck stood", async ({ page, context }) => {
  const world = await driverWithTrip();
  await office("POST", "hos/hours", {
    driverId: world.driver.id,
    status: "on_duty",
    asOf: at(-13),
    driveMinutes: 200,
    windowMinutes: 300,
    cycleMinutes: 2_000,
  });
  const ready = (status: string, driveMinutes: number) => ({
    asOf: at(-1),
    status,
    driveMinutes,
    windowMinutes: driveMinutes,
    cycleMinutes: 1_900,
    breakMinutes: 0,
    restingSince: status === "off_duty" ? at(-12) : null,
    recapMinutes: [],
  });
  const estimate = {
    seenAt: at(0),
    rests: [],
    parked: {
      from: at(-12),
      to: at(-1),
      atStop: true,
      counted: "unconfirmed",
      ifOffDuty: ready("off_duty", 660),
      ifOnDuty: ready("on_duty", 0),
    },
  };
  // The server these tests run against is from before it carried hours on.
  await page.route(`${SERVER}/v1/hos/available**`, async (route) => {
    const response = await route.fetch();
    const { items, ...rest } = await response.json();
    const asked = items.map((one: { entered: { status: string } | null }) =>
      one.entered?.status === "on_duty" ? { ...one, now: null, unusable: "may_have_rested", estimate } : one,
    );
    await route.fulfill({ response, json: { ...rest, items: asked } });
  });
  await signIn(page, world.username);
  await page.getByRole("link", { name: /Were you off duty/ }).click();
  const question = page.getByRole("region", { name: "Off duty the whole time?" });
  await expect(question).toBeVisible();
  await context.setOffline(true);
  await question.getByRole("button", { name: "Off duty" }).click();
  await expect(question).toBeHidden();
  await expect(page.getByText("1 waiting to send")).toBeVisible();
  // Not the 11 hours of when that rest was over.
  await expect(page.getByText("Working out your hours left.")).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByText("All sent")).toBeVisible(SOON);
  await expect(page.getByText("Working out your hours left.")).toBeHidden(SOON);
  const { items } = await office("GET", `hos/hours?driverId=${world.driver.id}`);
  expect(items).toHaveLength(2);
  expect(items.find((one: { status: string }) => one.status === "off_duty")).toMatchObject({
    driverId: world.driver.id,
    driveMinutes: 660,
  });
  await expect(question).toBeHidden();
});
