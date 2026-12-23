import { expect, test } from "@playwright/test";
import { at, driverWithTrip, office, signIn } from "./people.js";

test("a reminder about a medical card opens what is on file", async ({ page }) => {
  const world = await driverWithTrip();
  await office("PATCH", `drivers/${world.driver.id}`, {
    licenseState: "KY",
    cdlClass: "A",
    cdlEndorsements: ["H", "T"],
    medicalCardExpiresOn: at(24 * 12).slice(0, 10),
  });
  await signIn(page, world.username);
  // As a tap on the alert does.
  await page.goto("/open?path=/me/driver");
  await expect(page.getByRole("heading", { name: "License and medical card" })).toBeVisible();
  await expect(page.getByText("KY, Class A, Endorsements H, T")).toBeVisible();
  await expect(page.getByText("To Jan 1, 2099")).toBeVisible();
  await expect(page.getByText(/^1[123] days left$/)).toBeVisible();
});
