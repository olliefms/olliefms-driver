import { expect, type Page, test } from "@playwright/test";
import { driverInTruck, office, signIn } from "./people.js";

const SOON = { timeout: 15_000 };
const card = (page: Page, name: RegExp) => page.getByRole("region", { name });
const choose = (page: Page, unit: RegExp, part: string, answer: string) =>
  card(page, unit)
    .getByRole("group", { name: part, exact: true })
    .getByRole("radio", { name: answer, exact: true })
    .check();
const reportsOf = async (truck: string) =>
  (await office("GET", `maintenance/inspections?truckId=${truck}`)).items;

test("an inspection is filled in and signed without signal, and outlives a closed app", async ({
  page,
  context,
}) => {
  const world = await driverInTruck();
  const old = await office("POST", "me/defects", {
    trailerId: world.first.id,
    category: "electrical",
    description: "Left marker light out",
  });
  await signIn(page, world.username);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect(page.getByRole("link", { name: /Pre-trip inspection/ })).toBeVisible();
  await page.waitForTimeout(3_500);
  await context.setOffline(true);
  await page.reload();
  await page.getByRole("link", { name: /Pre-trip inspection/ }).click();

  // Nothing is signed while something is left.
  await page.getByLabel("Sign with your full name").fill("Dale Hart");
  await page.getByRole("button", { name: "Sign and send" }).click();
  await expect(page.getByRole("heading", { name: "Inspection" })).toBeVisible();

  await choose(page, /^Truck 12/, "Tires", "Defect");
  const truck = card(page, /^Truck 12/);
  await truck.getByLabel("What's wrong").fill("Nail in the right steer");
  await truck
    .getByRole("group", { name: "Safe to drive?" })
    .getByRole("radio", { name: "No", exact: true })
    .check();
  await truck.getByLabel(/^Choose from phone/).setInputFiles("public/icon-512.png");
  await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible();
  await truck.getByRole("button", { name: "The rest is OK" }).click();
  await page.reload();
  await page.goto("/truck");
  await page.getByRole("link", { name: /Continue/ }).click();
  await expect(page.getByLabel("What's wrong")).toHaveValue("Nail in the right steer");
  await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible();

  const trailer = card(page, /^Trailer R1/);
  await trailer.getByRole("radio", { name: "Still there", exact: true }).check();
  // The only electrical part there is.
  await expect(
    trailer.getByRole("group", { name: "Lights and reflectors" }).getByRole("radio", { name: "Defect" }),
  ).toBeChecked();
  await trailer
    .getByRole("group", { name: "Safe to drive?" })
    .getByRole("radio", { name: "Yes", exact: true })
    .check();
  await trailer.getByRole("button", { name: "The rest is OK" }).click();
  await page.getByLabel("Odometer (optional)").fill("412000");
  await page.getByLabel("Sign with your full name").fill("Dale Hart");
  await page.getByRole("button", { name: "Sign and send" }).click();
  await expect(page.getByText("1 waiting to send")).toBeVisible();
  await expect(page.getByRole("link", { name: /Pre-trip inspection/ })).toBeHidden();
  await context.setOffline(false);
  await expect(page.getByText("All sent")).toBeVisible(SOON);
  await expect(page.getByText(/is out of service/)).toBeVisible(SOON);
  // Whoever wrote it isn't asked to read it.
  await expect(page.getByRole("link", { name: /Defects on the last inspection/ })).toBeHidden();

  const [report, ...others] = await reportsOf(world.truck.id);
  expect(others).toEqual([]);
  expect(report).toMatchObject({
    kind: "pre_trip",
    odometer: 412_000,
    signature: { name: "Dale Hart" },
    units: [
      { condition: "unsafe", defects: [{ itemKey: "tires", documentIds: [expect.any(String)] }] },
      { condition: "defects", defects: [{ defectId: old.id, itemKey: "lights", seenAgain: true }] },
    ],
  });

  // To show at the roadside, without signal.
  await page.getByRole("link", { name: /Past inspections/ }).click();
  await expect(page.getByRole("link", { name: /Pre-trip/ })).toBeVisible();
  await context.setOffline(true);
  await page.getByRole("link", { name: /Pre-trip/ }).click();
  await expect(page.getByText("Nail in the right steer")).toBeVisible();
  await context.setOffline(false);
  const saved = page.waitForEvent("download");
  await page.getByRole("button", { name: "PDF" }).click();
  expect((await saved).suggestedFilename()).toMatch(/^inspection-12-.*\.pdf$/);
});

test("the next driver reads the last report with its repair, and signs it", async ({ page, browser }) => {
  const world = await driverInTruck();
  await signIn(page, world.username);
  await page.getByRole("link", { name: /Pre-trip inspection/ }).click();
  // Only the trailer, which is where the defect is.
  await page.getByRole("checkbox", { name: /^Truck/ }).uncheck();
  await choose(page, /^Trailer R1/, "Tires", "Defect");
  await page.getByLabel("What's wrong").fill("Cut sidewall");
  await page
    .getByRole("group", { name: "Safe to drive?" })
    .getByRole("radio", { name: "Yes", exact: true })
    .check();
  await page.getByRole("button", { name: "The rest is OK" }).click();
  await page.getByLabel("Sign with your full name").fill("Dale Hart");
  await page.getByRole("button", { name: "Sign and send" }).click();
  await expect(page.getByText("All sent")).toBeVisible(SOON);
  const [report] = await reportsOf(world.truck.id);
  const defect = report.units[0].defects[0].defectId;
  await office("POST", `maintenance/defects/${defect}/close`, { note: "Looked at it" });

  const next = await driverInTruck();
  await office("PUT", `trucks/${world.truck.id}/trailers`, { trailerIds: [] });
  await office("PUT", `trucks/${next.truck.id}/trailers`, { trailerIds: [world.first.id] });
  const other = await (await browser.newContext()).newPage();
  await signIn(other, next.username);
  await other.getByRole("link", { name: /Defects on the last inspection/ }).click();
  await expect(other.getByText("Cut sidewall")).toBeVisible();
  await expect(other.getByText("No repair needed", { exact: false }).first()).toBeVisible();
  await other.getByLabel("Sign with your full name").fill("Kim Ro");
  await other.getByRole("button", { name: "Sign", exact: true }).click();
  await expect(other.getByRole("link", { name: /Defects on the last inspection/ })).toBeHidden();
  const reviews = async () => (await office("GET", `maintenance/inspections/${report.id}`)).units[0].reviews;
  await expect.poll(async () => (await reviews()).length, SOON).toBe(1);
  expect(await reviews()).toMatchObject([{ name: "Kim Ro", certified: true }]);
});

test("a report that was refused can be changed and signed again", async ({ page }) => {
  const world = await driverInTruck();
  await signIn(page, world.username);
  await page.getByRole("link", { name: /Pre-trip inspection/ }).click();
  await page.getByRole("checkbox", { name: /^Trailer/ }).uncheck();
  await choose(page, /^Truck 12/, "Horn", "Defect");
  await page.getByLabel("What's wrong").fill("Silent");
  await page
    .getByRole("group", { name: "Safe to drive?" })
    .getByRole("radio", { name: "Yes", exact: true })
    .check();
  await page.getByLabel(/^Choose from phone/).setInputFiles("public/icon-512.png");
  await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible();
  await page.getByRole("button", { name: "The rest is OK" }).click();
  await page.getByLabel("Sign with your full name").fill("Dale Hart");
  const refusal = {
    type: "https://olliefms.org/problems/validation",
    title: "No",
    status: 400,
    detail: "No.",
  };
  await page.route("**/v1/me/inspections", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({
          status: 400,
          contentType: "application/problem+json",
          headers: { "access-control-allow-origin": "*" },
          body: JSON.stringify(refusal),
        })
      : route.continue(),
  );
  await page.getByRole("button", { name: "Sign and send" }).click();
  await page.getByRole("link", { name: "1 not accepted" }).click(SOON);
  await page.unroute("**/v1/me/inspections");
  await page.getByRole("button", { name: "Change" }).click();
  await expect(page.getByLabel("What's wrong")).toHaveValue("Silent");
  await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible();
  await page.getByLabel("What's wrong").fill("Horn is silent");
  await page.getByLabel("Sign with your full name").fill("Dale Hart");
  await page.getByRole("button", { name: "Sign and send" }).click();
  await expect(page.getByText("All sent")).toBeVisible(SOON);
  const reports = await reportsOf(world.truck.id);
  expect(reports).toHaveLength(1);
  expect(reports[0].units).toMatchObject([
    { defects: [{ description: "Horn is silent", documentIds: [expect.any(String)] }] },
  ]);
});
