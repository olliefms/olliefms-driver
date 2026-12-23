import { expect, test } from "@playwright/test";
import { driverWithTrip, office, signIn } from "./people.js";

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
