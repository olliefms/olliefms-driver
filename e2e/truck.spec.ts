import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import { driverInTruck, office, signIn } from "./people.js";
import { SERVER, TOKEN_FILE } from "./setup.js";

const SOON = { timeout: 15_000 };

/** How many pages of the permit book the phone holds. */
const pagesKept = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const opening = indexedDB.open("olliefms-driver");
        opening.onerror = () => reject(opening.error);
        opening.onsuccess = () => {
          const asked = opening.result.transaction("book").objectStore("book").count();
          asked.onsuccess = () => {
            opening.result.close();
            resolve(asked.result);
          };
        };
      }),
  );

test("trailers are dropped and hooked without signal, and one nobody knows is added", async ({
  page,
  context,
}) => {
  const world = await driverInTruck();
  await signIn(page, world.username);
  await page.getByRole("link", { name: /^Truck 12/ }).click();
  await expect(page.getByText(`Trailer R1-${world.tag}`)).toBeVisible();
  await context.setOffline(true);
  await page.getByRole("button", { name: `Drop R1-${world.tag}` }).click();
  await page.getByRole("link", { name: /No trailer/ }).click();
  await page.getByLabel("Trailer number").fill(`R2-${world.tag}`);
  await page.getByRole("button", { name: `Hook R2-${world.tag}` }).click();
  await expect(page.getByText(`Trailer R2-${world.tag}`)).toBeVisible();
  await expect(page.getByText(`Trailer R1-${world.tag}`)).toBeHidden();
  // One hooked by mistake and taken back never gets there.
  await page.getByRole("button", { name: `Drop R2-${world.tag}` }).click();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText(`Trailer R2-${world.tag}`)).toBeVisible();
  await expect(page.getByText("2 waiting to send")).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByText("All sent")).toBeVisible(SOON);
  expect(await world.hooked()).toEqual([world.second.id]);

  // A mistyped number, and then the truth.
  await page.getByRole("link", { name: /Another trailer/ }).click();
  await page.getByLabel("Trailer number").fill(`LS-${world.tag}`);
  await page.getByRole("button", { name: `Hook LS-${world.tag}` }).click();
  await page.getByRole("link", { name: "1 not accepted" }).click(SOON);
  await page.getByRole("button", { name: "Change" }).click();
  await page.getByLabel("Owner").fill("Landstar");
  await page.getByRole("button", { name: `Hook LS-${world.tag}` }).click();
  await expect.poll(async () => (await world.hooked()).length, SOON).toBe(2);
  await expect(page.getByText("All sent")).toBeVisible(SOON);
  await expect(page.getByText(`Trailer LS-${world.tag}`)).toBeVisible();
});

test("a defect goes to the office with its photo, and another driver's is seen first", async ({ page }) => {
  const world = await driverInTruck();
  const old = await office("POST", "me/defects", {
    trailerId: world.first.id,
    category: "electrical",
    description: "Left marker light out",
  });
  await signIn(page, world.username);
  await page.getByRole("link", { name: /1 defect to check/ }).click();
  await page.getByRole("button", { name: /Left marker light out/ }).click();
  await expect(page.getByRole("button", { name: /Left marker light out/ })).toBeHidden();
  const seen = async () => (await office("GET", `maintenance/defects/${old.id}`)).acknowledgements.length;
  await expect.poll(seen, SOON).toBe(1);

  await page.getByRole("link", { name: /Another defect/ }).click();
  await page.getByRole("radio", { name: /^Truck/ }).check();
  await page.getByRole("radio", { name: "Tires" }).check();
  await page.getByLabel("What's wrong").fill("Flat on the right drive");
  await page.getByRole("radio", { name: "No", exact: true }).check();
  await page.getByLabel(/^Choose from phone/).setInputFiles("public/icon-512.png");
  await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible();
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText(/is out of service/)).toBeVisible(SOON);
  await expect(page.getByText("All sent")).toBeVisible(SOON);
  const { items } = await office("GET", `maintenance/defects?truckId=${world.truck.id}`);
  expect(items).toMatchObject([{ category: "tires", unsafe: true, documentIds: [expect.any(String)] }]);
});

test("the permit book opens without signal, pages and all, and goes with the sign-out", async ({
  page,
  context,
}) => {
  const world = await driverInTruck();
  const permit = await office("POST", "compliance/records", {
    kind: "filing",
    type: "irp_cab_card",
    truckId: world.truck.id,
    number: "IRP-77",
    carryInCab: true,
    expiresOn: "2099-03-31",
  });
  const form = new FormData();
  const link = { kind: "complianceRecord", id: permit.id };
  form.set("metadata", JSON.stringify({ type: "permit", links: [link] }));
  form.set("page", new Blob([readFileSync("public/icon-512.png")], { type: "image/png" }), "card.png");
  const filed = await fetch(`${SERVER}/v1/documents`, {
    method: "POST",
    headers: { authorization: `Bearer ${readFileSync(TOKEN_FILE, "utf8")}` },
    body: form,
  });
  expect(filed.ok, await filed.text()).toBe(true);
  await signIn(page, world.username);
  await page.evaluate(() => navigator.serviceWorker.ready);
  const pages = () => pagesKept(page);
  await expect.poll(pages, SOON).toBe(1);
  await page.waitForTimeout(3_500);
  // Read again and cut off, which must not cost what is kept.
  await page.getByRole("link", { name: /^Truck 12/ }).click();
  await page.getByRole("link", { name: "Trip", exact: true }).click();
  await context.setOffline(true);
  await page.reload();
  await page.getByRole("link", { name: /^Truck 12/ }).click();
  await page.getByRole("link", { name: /Permit book/ }).click();
  await page.getByRole("link", { name: /IRP-77/ }).click();
  await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible();
  await expect(page.getByText("Mar 31, 2099")).toBeVisible();
  await context.setOffline(false);
  await page.getByRole("link", { name: "More" }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("button", { name: /^Sign in/ })).toBeVisible(SOON);
  // The sign-out may still be on its way to another page.
  await expect(async () => expect(await pages()).toBe(0)).toPass(SOON);
});

test("the lease and its carrier are in the permit book, also without signal", async ({ page, context }) => {
  const world = await driverInTruck();
  // The server these tests run against is from before leases.
  const lease = {
    id: "l",
    number: "L-204",
    startsOn: "2026-01-01",
    endsOn: "2099-03-31",
    carrier: {
      id: "c",
      name: "Ridge",
      legalName: "Ridge Carriers LLC",
      mcNumber: "123456",
      dotNumber: "7654321",
      scac: null,
      address: { line1: "10 Main St", line2: null, city: "Memphis", state: "TN", postalCode: "38103" },
      phone: "901-555-0142",
      email: null,
    },
    // As the server has them, the agreement filed first.
    documents: [
      { id: "agreement", type: "lease_agreement", pages: 2 },
      { id: "statement", type: "lease_statement", pages: 1 },
    ],
  };
  const ifta = {
    id: "ifta",
    kind: "filing",
    type: "ifta_license",
    label: "IFTA license",
    number: "IFTA-9",
    issuer: null,
    jurisdictions: [],
    holder: { kind: "carrier", id: "c", label: "Ridge" },
    tripId: null,
    validFrom: null,
    expiresOn: null,
    status: "active",
    documents: [],
  };
  const stand = (path: string | RegExp, more: object) =>
    page.route(path, async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...(await response.json()), ...more } });
    });
  const BOOK = `${SERVER}/v1/me/permit-book`;
  await stand(BOOK, { lease, items: [ifta], missing: [] });
  await page.route(/permit-book\/documents\//, (route) =>
    route.fulfill({
      path: "public/icon-512.png",
      contentType: "image/png",
      headers: { "access-control-allow-origin": "*" },
    }),
  );
  await signIn(page, world.username);
  await page.evaluate(() => navigator.serviceWorker.ready);
  const pages = () => pagesKept(page);
  await expect.poll(pages, SOON).toBe(3);
  await page.waitForTimeout(3_500);
  // A stand-in would go on answering.
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await context.setOffline(true);
  await page.reload();
  await page.getByRole("link", { name: /^Truck 12/ }).click();
  await page.getByRole("link", { name: /Permit book/ }).click();
  await expect(page.getByRole("link", { name: /^IFTA license/ })).toContainText("Ridge Carriers LLC, IFTA-9");
  const row = page.getByRole("link", { name: /^Leased to Ridge Carriers LLC/ });
  await expect(row).toContainText("USDOT 7654321, MC 123456");
  await row.click();
  await expect(page.getByLabel("Details")).toContainText("10 Main St, Memphis, TN 38103");
  await expect(page.getByLabel("Details")).toContainText(`12-${world.tag}`);
  await expect(page.getByRole("link", { name: "901-555-0142" })).toHaveAttribute("href", "tel:9015550142");
  await expect(page.getByRole("heading", { level: 2 })).toHaveText(["Statement of lease", "Lease agreement"]);
  await expect(page.getByRole("img", { name: "Page 3" })).toBeVisible();

  // In another truck, whose lease ran out and has no papers.
  const truck = { id: "other", unitNumber: "14" };
  const holder = { kind: "carrier", id: "c", label: "Ridge" };
  const missing = [{ kind: "filing", type: "ifta_license", label: "IFTA license", holder }];
  const ended = { ...lease, endsOn: "2026-06-30", documents: [] };
  await stand(BOOK, { truck, lease: ended, items: [], missing });
  await page.route(`${SERVER}/v1/me/equipment`, async (route) => {
    const response = await route.fetch();
    const all = await response.json();
    await route.fulfill({ response, json: { ...all, truck: { ...all.truck, ...truck } } });
  });
  await context.setOffline(false);
  await expect.poll(pages, SOON).toBe(0);
  await expect(page.getByText("No scan on file.")).toBeVisible();
  await expect(page.getByLabel("Details")).toContainText(/Truck\s*14/);
  await page.getByRole("link", { name: "Back" }).click();
  await expect(page.getByText("Ended Jun 30, 2026")).toBeVisible();
  await expect(page.getByText("Not on file: IFTA license, Ridge Carriers LLC")).toBeVisible();
  await expect(page.getByText("Nothing in it yet.")).toBeHidden();
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

test("a trailer reported unsafe doesn't keep the other one on the truck", async ({ page }) => {
  const world = await driverInTruck();
  await office("PUT", `trucks/${world.truck.id}/trailers`, {
    trailerIds: [world.first.id, world.second.id],
  });
  await signIn(page, world.username);
  await page.getByRole("link", { name: /^Truck 12/ }).click();
  await page.getByRole("link", { name: /None reported/ }).click();
  await page.getByRole("radio", { name: new RegExp(`R1-${world.tag}`) }).check();
  await page.getByRole("radio", { name: "Brakes" }).check();
  await page.getByLabel("What's wrong").fill("Air leak");
  await page.getByRole("radio", { name: "No", exact: true }).check();
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByText("All sent")).toBeVisible(SOON);
  await page.goto("/truck");
  await page.getByRole("button", { name: `Drop R2-${world.tag}` }).click();
  await expect.poll(world.hooked, SOON).toEqual([world.first.id]);
});

test("the trip's trailer is named until it is hooked, also in place of another", async ({
  page,
  context,
}) => {
  const world = await driverInTruck();
  const planned = async () => (await world.read()).trailers.map(({ id }: { id: string }) => id);
  await office("PUT", `trucks/${world.truck.id}/trailers`, { trailerIds: [] });
  await office("PATCH", `trips/${world.trip.id}`, { trailerIds: [world.second.id] });
  await signIn(page, world.username);
  await expect(page.getByText("No trailer hooked")).toBeVisible();
  await expect(page.getByRole("link", { name: `Trailer R2-${world.tag} For this trip` })).toBeVisible();

  await office("PUT", `trucks/${world.truck.id}/trailers`, { trailerIds: [world.first.id] });
  await page.reload();
  await expect(page.getByText(`Trailer R1-${world.tag}`)).toBeVisible();
  await context.setOffline(true);
  await page.getByRole("link", { name: /For this trip/ }).click();
  const swap = page.getByRole("button", { name: `Hook R2-${world.tag}, drop R1-${world.tag}` });
  await expect(swap).toBeEnabled();
  const box = await swap.boundingBox();
  if (!box) throw new Error("no button");
  // Twice, where the next page has its Drop button.
  await page.mouse.click(box.x + box.width - 30, box.y + 6);
  await page.waitForTimeout(200);
  await page.mouse.click(box.x + box.width - 30, box.y + 6);
  await expect(page.getByRole("button", { name: `Drop R2-${world.tag}` })).toBeVisible();
  await expect(page.getByText("For this trip")).toBeHidden();
  await context.setOffline(false);
  await expect(page.getByText("All sent")).toBeVisible(SOON);
  expect(await world.hooked()).toEqual([world.second.id]);
  expect(await planned()).toEqual([world.second.id]);
  await expect(page.getByText("For this trip")).toBeHidden();
});

test("what the company switches off is not offered, and an entry for it holds up nothing", async ({
  page,
}) => {
  const world = await driverInTruck();
  await signIn(page, world.username);
  let on: string[] | undefined;
  // Not switched on the server, which other tests share, and which may be from before there were switches.
  await page.route(`${SERVER}/v1/me`, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), ...(on && { features: on }) } });
  });
  await page.route(`${SERVER}/v1/me/defects`, (route) =>
    route.fulfill({
      status: 403,
      headers: { "access-control-allow-origin": "*" },
      json: { type: "https://olliefms.org/problems/feature-off", status: 403, title: "Feature Off" },
    }),
  );
  await expect(page.getByRole("link", { name: "Pay" })).toBeVisible();
  await page.getByRole("link", { name: /^Truck 12/ }).click();
  await expect(page.getByRole("region", { name: "Inspections" })).toBeVisible();
  // Switched off since the app last asked.
  on = [];
  await page.getByRole("link", { name: /None reported/ }).click();
  await page.getByRole("radio", { name: /^Truck/ }).check();
  await page.getByRole("radio", { name: "Tires" }).check();
  await page.getByLabel("What's wrong").fill("Worn");
  await page.getByRole("radio", { name: "Yes", exact: true }).check();
  await page.getByRole("button", { name: "Send" }).click();
  await page.getByRole("link", { name: "1 not accepted" }).click();
  await expect(page.getByText("Your company has switched this off.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Pay" })).toHaveCount(0);
  for (const at of ["/pay", "/hours", "/truck/defect", "/truck/inspect"]) {
    await page.goto(at);
    await expect(page.getByRole("heading", { name: "Your company has switched this off" })).toBeVisible();
  }
  await page.goto("/truck");
  await expect(page.getByRole("link", { name: /Permit book/ })).toBeVisible();
  await expect(page.getByRole("region", { name: "Inspections" })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Defects" })).toHaveCount(0);
  await page.getByRole("button", { name: `Drop R1-${world.tag}` }).click();
  await expect(page.getByText("1 not accepted", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "More" }).click();
  await expect(page.getByRole("link", { name: "License and medical card" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Hours" })).toHaveCount(0);
});
