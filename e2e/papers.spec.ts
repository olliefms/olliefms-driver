import { expect, type Page, test } from "@playwright/test";
import { driverWithTrip, office, signIn } from "./people.js";

const SOON = { timeout: 15_000 };

const day = (by: number) => new Date(Date.now() + by * 86_400_000).toISOString().slice(0, 10);

/** A photo at a phone's size, drawn in the page and given to the camera's button. */
async function photograph(page: Page, name = /^(Take photo|Add page)$/) {
  const bytes = await page.evaluate(async () => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 3000, height: 4000 });
    const pen = canvas.getContext("2d") as CanvasRenderingContext2D;
    pen.fillStyle = "white";
    pen.fillRect(0, 0, 3000, 4000);
    pen.fillStyle = "black";
    pen.font = "200px sans-serif";
    pen.fillText("Straight bill of lading", 300, 500);
    pen.fillText(`${Math.random()}`, 300, 900);
    return canvas.toDataURL("image/jpeg").split(",")[1] ?? "";
  });
  const file = { name: "a.jpg", mimeType: "image/jpeg", buffer: Buffer.from(bytes, "base64") };
  await page.getByLabel(name).setInputFiles(file);
}

test("a POD is photographed, filed to the stop the driver is at, and can be taken back", async ({ page }) => {
  const world = await driverWithTrip();
  await signIn(page, world.username);
  await page.getByRole("button", { name: "Arrive", exact: true }).click();
  await expect(page.getByText("All sent")).toBeVisible(SOON);
  await page.getByRole("link", { name: "Scan" }).click();
  await photograph(page);
  await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible();
  await photograph(page);
  await expect(page.getByRole("img", { name: "Page 2" })).toBeVisible();
  await page.getByRole("radio", { name: "POD" }).check();
  await expect(page.getByLabel("Stop")).toContainText(`Ridgeway ${world.tag}`);
  await page.getByLabel("Note").fill("2 cases short");
  await page.getByRole("button", { name: "Send" }).click();
  await page.getByRole("link", { name: /^POD.*2 pages/ }).click(SOON);
  await expect(page.getByRole("img", { name: "Page 2" })).toBeVisible();
  const [stop] = (await world.read()).stops;
  const { items } = await office("GET", `documents?tripStopId=${stop.id}`);
  expect(items).toMatchObject([{ type: "pod", notes: "2 cases short" }]);
  // Small enough for a truck stop, large enough to read.
  expect(items[0].pages[0].mediaType).toBe("image/jpeg");
  expect(items[0].pages[0].size).toBeLessThan(700_000);
  await page.getByRole("button", { name: "Remove this paper" }).click();
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(page.getByRole("heading", { name: `Ridgeway ${world.tag}` })).toBeVisible();
  await expect(page.getByRole("link", { name: /^POD/ })).toBeHidden();
});

test("a receipt entered without signal survives a restart, and is followed to its approval", async ({
  page,
  context,
}) => {
  const world = await driverWithTrip();
  await signIn(page, world.username);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect(page.getByRole("button", { name: "Arrive", exact: true })).toBeVisible();
  await page.waitForTimeout(4_000);
  await context.setOffline(true);
  await page.getByRole("link", { name: "Scan" }).click();
  await photograph(page);
  await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible();
  // As when the phone closes the app behind its camera.
  await page.reload();
  await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible();
  await page.getByRole("radio", { name: "Fuel" }).check();
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByRole("alert")).toHaveText(/Enter the amount/);
  await page.getByLabel("Amount").fill("412.60");
  await page.getByRole("radio", { name: "Me", exact: true }).check();
  await page.getByLabel("Gallons").fill("100.2");
  await page.getByLabel("State").fill("tn");
  await page.getByLabel("Where").fill("Loves 412");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByRole("heading", { name: "Pay" })).toBeVisible();
  await page.reload();
  await expect(page.getByText("1 waiting to send")).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByText("All sent")).toBeVisible(SOON);
  const find = async () => (await office("GET", `expenses?driverId=${world.driver.id}`)).items;
  const [expense] = await find();
  expect(expense).toMatchObject({
    category: "fuel",
    amount: 412.6,
    paidBy: "driver",
    vendor: "Loves 412",
    jurisdiction: "TN",
    quantity: 100.2,
    tripId: world.trip.id,
  });
  expect(expense.documentIds).toHaveLength(1);

  await office("POST", `expenses/${expense.id}/review`, { decision: "reject", note: "Blurry" });
  await page.getByRole("link", { name: /^Alerts/ }).click();
  await page.getByRole("link", { name: /Expense rejected/ }).click(SOON);
  await expect(page.getByText("Blurry")).toBeVisible();
  await photograph(page);
  await expect(page.getByRole("img", { name: "Page 1" }).first()).toBeVisible();
  await page.getByLabel("Note").fill("Better photo");
  await page.getByRole("button", { name: "Send again" }).click();
  await expect.poll(async () => (await find())[0].status, SOON).toBe("submitted");
  expect((await find())[0]).toMatchObject({ resubmission: { note: "Better photo" } });
  expect((await find())[0].documentIds).toHaveLength(2);
  await office("POST", `expenses/${expense.id}/review`, { decision: "approve" });
  await page.getByRole("link", { name: "Pay" }).click();
  await page.getByRole("radio", { name: "Receipts" }).check();
  await expect(page.getByText("$412.60 back to you")).toBeVisible(SOON);
});

test("a statement shows what was paid and for what, and comes as a PDF", async ({ page }) => {
  const world = await driverWithTrip();
  await office("POST", "pay-adjustments", {
    driverId: world.driver.id,
    amount: 250,
    note: "Safety bonus",
    kind: "bonus",
  });
  const draft = await office("POST", "settlements", {
    driverId: world.driver.id,
    periodStart: day(-6),
    periodEnd: day(0),
  });
  await office("POST", `settlements/${draft.id}/approve`, {});
  await signIn(page, world.username);
  await page.getByRole("link", { name: "Pay" }).click();
  await page.getByRole("link", { name: /\$250\.00/ }).click();
  await expect(page.getByRole("heading", { name: "$250.00" })).toBeVisible();
  await expect(page.getByText("Safety bonus")).toBeVisible();
  const saved = page.waitForEvent("download");
  await page.getByRole("button", { name: "PDF" }).click();
  expect((await saved).suggestedFilename()).toMatch(/^ST-.*\.pdf$/);
  await page.waitForTimeout(3_500); // it is kept every three seconds
  // Money is read from the server each time, and not kept on the phone.
  const kept = await page.evaluate(
    () =>
      new Promise<string>((done) => {
        const opening = indexedDB.open("olliefms-driver");
        opening.onsuccess = () => {
          const asked = opening.result.transaction("kept").objectStore("kept").getAll();
          asked.onsuccess = () => done(JSON.stringify(asked.result));
        };
      }),
  );
  expect(kept).toContain("trips");
  expect(kept).not.toMatch(/Net pay|netPay|Safety bonus/);
});
