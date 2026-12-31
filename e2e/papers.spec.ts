import { expect, type Page, test } from "@playwright/test";
import { driverWithTrip, office, signIn } from "./people.js";
import { SERVER } from "./setup.js";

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
  // A browser keeps what it was allowed to, past a sign-out.
  const cached = await page.evaluate(async () => {
    const [last] = performance.getEntriesByType("resource").filter(({ name }) => name.endsWith("/content"));
    return fetch(last?.name ?? "", { cache: "only-if-cached", mode: "same-origin" }).then(
      () => true,
      () => fetch(last?.name ?? "", { cache: "force-cache" }).then(({ ok }) => ok),
    );
  });
  expect(cached).toBe(false);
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
  // Sending it again came back here. The menu opens Pay from its start.
  await expect(page.getByRole("radio", { name: "Receipts" })).toBeChecked();
  await page.getByRole("link", { name: "Pay" }).click();
  await expect(page.getByRole("radio", { name: "Statements" })).toBeChecked();
  await page.getByRole("radio", { name: "Receipts" }).check();
  await expect(page.getByText("$412.60 back to you")).toBeVisible(SOON);

  // The server these tests run against is from before the office could pay it back by itself.
  const reimbursement = { id: "r", paidOn: "2099-12-30", method: "check", reference: "1042", amount: 412.6 };
  await page.route(/\/v1\/expenses[/?]/, async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    const json = body.items
      ? { ...body, items: body.items.map((one: object) => ({ ...one, reimbursement })) }
      : { ...body, reimbursement };
    await route.fulfill({ response, json });
  });
  // Where the alert about one payment for several receipts leads.
  await page.getByRole("radio", { name: "Statements" }).check();
  await page.evaluate(() =>
    navigator.serviceWorker.dispatchEvent(
      new MessageEvent("message", { data: { open: "/open?path=%2Fexpenses" } }),
    ),
  );
  await expect(page.getByRole("radio", { name: "Receipts" })).toBeChecked();
  await page.goBack();
  await expect(page.getByRole("radio", { name: "Statements" })).toBeChecked();
  await page.goForward();
  await page.reload();
  await page.getByRole("link", { name: /\$412\.60 paid back Dec 30, 2099/ }).click();
  await expect(page.getByLabel("Decision")).toHaveText("$412.60 paid back Dec 30, 2099By check 1042");
  await page.unrouteAll({ behavior: "ignoreErrors" });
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
  // The alert about it, which may come up meanwhile, names the amount too.
  await page
    .getByRole("region", { name: "Statements" })
    .getByRole("link", { name: /\$250\.00/ })
    .click();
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

test("per diem stands on its own in a statement, and the year's days away come as a PDF", async ({
  page,
}) => {
  const world = await driverWithTrip();
  await office("POST", "pay-adjustments", {
    driverId: world.driver.id,
    amount: 400,
    note: "Miles",
    kind: "bonus",
  });
  const draft = await office("POST", "settlements", {
    driverId: world.driver.id,
    periodStart: day(-6),
    periodEnd: day(0),
  });
  await office("POST", `settlements/${draft.id}/approve`, {});
  // The server these tests run against is from before per diem.
  await page.route(`${SERVER}/v1/settlements/${draft.id}`, async (route) => {
    const response = await route.fetch();
    const one = await response.json();
    const [line] = one.lines;
    const lines = [
      { ...line, kind: "per_diem", description: "Per diem, 2,500 miles", amount: 360 },
      {
        ...line,
        kind: "per_diem_excess",
        description: "Per diem over the IRS limit of $360.00, taxable",
        amount: 40,
      },
    ];
    await route.fulfill({ response, json: { ...one, lines, perDiem: { taxFree: 360, overLimit: 40 } } });
  });
  await signIn(page, world.username);
  // Nothing of days away from a server that has none.
  const none = page.waitForResponse(
    (one) => one.url().includes("/days-away?") && one.request().method() === "GET",
  );
  await page.getByRole("link", { name: "Pay" }).click();
  expect((await none).status()).toBe(404);
  await expect(page.getByRole("region", { name: "Statements" }).getByRole("link")).toHaveCount(1);
  await expect(page.getByText("Days away")).toHaveCount(0);
  await page
    .getByRole("region", { name: "Statements" })
    .getByRole("link", { name: /\$400\.00/ })
    .click();
  await expect(page.getByRole("region", { name: "Tax-free per diem" })).toContainText(
    "Per diem, 2,500 miles$360.00",
  );
  await expect(page.getByRole("region", { name: "Taxable per diem" })).toContainText(
    "Over the IRS limit$40.00",
  );

  // Out of a fixed total: the pay, less per diem, and per diem added back.
  await page.route(`${SERVER}/v1/settlements/${draft.id}`, async (route) => {
    const response = await route.fetch();
    const one = await response.json();
    const [line] = one.lines;
    const lines = [
      { ...line, kind: "trip_pay", description: "Trip T-1", amount: 1400 },
      {
        ...line,
        description: "Trip pay taken out as per diem",
        amount: -1360,
        detail: { perDiemFromPay: true },
      },
      { ...line, kind: "per_diem", description: "Per diem, 18 days away paid as 17 at $80.00", amount: 1360 },
    ];
    await route.fulfill({ response, json: { ...one, lines, perDiem: { taxFree: 1360, fromPay: 1360 } } });
  });
  await page.reload();
  await expect(page.getByRole("region", { name: "Trips" })).toContainText(
    /T-1.*\$1,400\.00Less per diem−\$1,360\.00Taxable trip pay\$40\.00/,
  );
  await expect(page.getByRole("region", { name: "Tax-free per diem" })).toContainText(
    "Per diem, 17 days at $80.00$1,360.00",
  );
  await expect(page.getByRole("region", { name: "Adjustments" })).toHaveCount(0);

  // Large text on a small phone: every amount stays on the screen.
  const size = page.viewportSize();
  await page.setViewportSize({ width: 320, height: 640 });
  await page.evaluate(() => document.documentElement.style.setProperty("font-size", "32px"));
  const right = await page
    .locator(".amount")
    .evaluateAll((all) => Math.max(...all.map((one) => one.getBoundingClientRect().right)));
  expect(right).toBeLessThanOrEqual(320);
  if (size) await page.setViewportSize(size);

  const year = Number(day(0).slice(0, 4));
  const away = { needsReview: false, place: "Joliet, IL", correction: null };
  await page.route(`${SERVER}/v1/drivers/${world.driver.id}/days-away**`, async (route) => {
    const url = new URL(route.request().url());
    const headers = { "access-control-allow-origin": "*" };
    if (url.pathname.endsWith("/pdf"))
      return route.fulfill({ headers, contentType: "application/pdf", body: `%PDF ${url.search}` });
    const of = url.searchParams.get("from")?.slice(0, 4);
    const items = [
      { ...away, day: `${of}-03-02`, counts: "leaving" },
      { ...away, day: `${of}-03-03`, counts: "full", needsReview: of === String(year) },
      { ...away, day: `${of}-03-04`, counts: "returning" },
      { ...away, day: `${of}-04-01`, counts: null, correction: { reason: "Was home that night" } },
    ];
    // Last year's, as a server answers that can tell what it counted.
    const counted = of === String(year) ? undefined : [{ from: `${of}-02-10`, to: `${of}-12-31` }];
    return route.fulfill({ headers, json: { items, counted } });
  });
  await page.route(/days-away\?from=/, (route) => route.abort(), { times: 2 });
  await page.goto("/pay");
  // Unread isn't none: the way there stays.
  await page.getByRole("link", { name: "Days away", exact: true }).waitFor();
  await page.reload();
  await page.getByRole("link", { name: `Days away 3 days in ${year}` }).click();
  await expect(
    page.getByText(
      `3 days in ${year}, the first on Mar 2, 1 full, 2 leaving or coming home. 1 of them in review`,
    ),
  ).toBeVisible();
  await expect(page.getByRole("region", { name: "April" })).toContainText("Office: Was home that night");
  await page.getByRole("radio", { name: String(year - 1) }).check();
  await expect(
    page.getByText(`3 days in ${year - 1}, 1 full, 2 leaving or coming home`, { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Days may be missing: Jan 1 to Feb 9")).toBeVisible();
  const saved = page.waitForEvent("download");
  await page.getByRole("button", { name: "PDF" }).click();
  expect((await saved).suggestedFilename()).toBe(`Days-away-${year - 1}.pdf`);
});

test("a receipt whose photos are turned down can be put right, and is asked for once", async ({ page }) => {
  const world = await driverWithTrip();
  await signIn(page, world.username);
  let refuse = true;
  await page.route("**/v1/documents", (route) =>
    refuse && route.request().method() === "POST"
      ? route.fulfill({
          status: 413,
          contentType: "application/problem+json",
          headers: { "access-control-allow-origin": "*" },
          body: JSON.stringify({
            type: "x",
            title: "Too large",
            status: 413,
            detail: "The upload is too large",
          }),
        })
      : route.continue(),
  );
  await page.getByRole("link", { name: "Scan" }).click();
  await photograph(page);
  await page.getByRole("radio", { name: "Lumper" }).check();
  await page.getByLabel("Amount").fill("145");
  await page.getByRole("radio", { name: "Company", exact: true }).check();
  await page.getByRole("button", { name: "Send" }).click();
  await page.getByRole("link", { name: "1 not accepted" }).click(SOON);
  await expect(page.getByText("The upload is too large.")).toBeVisible();
  const find = async () => (await office("GET", `expenses?driverId=${world.driver.id}`)).items;
  expect(await find()).toHaveLength(1);
  refuse = false;
  await page.getByRole("button", { name: "Change" }).click();
  await expect(page.getByLabel("Amount")).toHaveValue("145.00");
  expect(await find()).toHaveLength(0);
  await page.getByLabel("Amount").fill("154");
  await page.getByRole("button", { name: "Send" }).click();
  await expect.poll(async () => (await find())[0]?.documentIds.length, SOON).toBe(1);
  expect(await find()).toMatchObject([{ amount: 154, category: "lumper", tripId: world.trip.id }]);
});

test("photos go on being added while the driver looks at another page", async ({ page }) => {
  const world = await driverWithTrip();
  await signIn(page, world.username);
  await page.getByRole("link", { name: "Scan" }).click();
  await page.getByLabel(/^Choose from phone/).setInputFiles(Array(6).fill("public/icon-512.png"));
  await page.getByRole("link", { name: "More" }).click();
  await page.getByRole("link", { name: "Scan" }).click();
  await expect(page.getByRole("img", { name: /^Page/ })).toHaveCount(6);
});

test("a driver sees where they stand on their bonuses, and what counted against them", async ({ page }) => {
  const world = await driverWithTrip();
  const stop = world.trip.stops[1].id;
  const [trip, number] = [world.trip.id, world.trip.tripNumber];
  const item = { day: day(-1), tripId: trip, tripNumber: number, stopId: stop, place: "Halden" };
  const measured = { good: null, of: null, against: [], excused: [] };
  const period = { key: "period:2026-10-01", from: "2026-10-01", to: "2026-12-31" };
  const result = {
    capped: false,
    noTrips: false,
    notEmployed: false,
    event: null,
    waiting: [],
    musts: [],
    extras: [],
    measured: [],
  };
  const safe = {
    ...period,
    program: { id: "p1", name: "Safe and on time", description: "On all your miles.", period: "quarter" },
    rules: { base: { basis: "per_mile", rate: 0.02 }, maxAmount: null },
    result: {
      ...result,
      amount: null,
      soFar: 93,
      waiting: [{ for: "paperwork", tripId: trip, tripNumber: number, stopId: stop }],
      musts: [
        { measure: "violations", goal: 0, met: true },
        { measure: "paperwork_percent", goal: 90, met: true },
      ],
      base: { basis: "per_mile", rate: 0.02, quantity: 3720, amount: 74.4 },
      extras: [
        {
          measure: "on_time_percent",
          goal: 75,
          part: { basis: "per_mile", rate: 0.005, quantity: 3720, amount: 18.6 },
          next: { goal: 95, basis: "per_mile", rate: 0.015 },
        },
      ],
      measured: [
        { ...measured, measure: "violations", value: 0 },
        { ...measured, measure: "paperwork_percent", value: null },
        {
          measure: "on_time_percent",
          value: 80,
          good: 4,
          of: 5,
          against: [{ ...item, late: 48, excused: null }],
          excused: [{ ...item, late: 72, excused: "Held at the shipper" }],
        },
      ],
    },
  };
  const event = (name: string, amount: number | null, soFar: number) => ({
    program: { id: name, name, description: null, period: "event" },
    key: name,
    from: "2027-01-25",
    to: "2027-01-25",
    result: { ...result, amount, soFar, event: { on: "anniversary", day: "2027-01-25", about: "1" } },
  });
  const weekly = {
    ...safe,
    key: "week",
    from: day(-3),
    to: day(3),
    program: { id: "p2", name: "Weekly safety", description: null, period: "pay_period" },
    result: {
      ...result,
      amount: 0,
      soFar: 0,
      cut: { days: 3, of: 7 },
      capped: true,
      musts: [{ measure: "preventable_accidents", goal: 0, days: 90, met: false, clearOn: "2099-02-01" }],
      base: null,
      measured: [
        {
          ...measured,
          measure: "preventable_accidents",
          days: 90,
          value: 1,
          against: [{ ...item, tripNumber: null, place: null, late: null, recordId: "r1", excused: null }],
        },
      ],
    },
  };
  const decided = { ...period, id: "a1", programName: "Fuel", settledOn: null };
  // The server these tests run against is from before bonuses.
  await page.route(`${SERVER}/v1/drivers/${world.driver.id}/bonuses`, (route) =>
    route.fulfill({
      headers: { "access-control-allow-origin": "*" },
      json: {
        current: [event("Anniversary", 150, 150), safe, weekly],
        waiting: [
          event("Clean inspection", null, 0),
          {
            ...safe,
            key: "q3",
            from: "2026-07-01",
            to: "2026-09-30",
            result: { ...result, amount: 500, soFar: 500 },
          },
        ],
        decided: [
          { ...decided, id: "a2", decision: "approved", amount: 50, reason: null },
          { ...decided, decision: "declined", amount: 0, reason: "Left in November" },
        ],
      },
    }),
  );
  await signIn(page, world.username);
  await page.getByRole("link", { name: "Pay" }).click();
  await page.getByRole("link", { name: "Bonuses $93.00 so far, $500.00 in review" }).click();
  const card = page.getByRole("region", { name: "Safe and on time, Q4 2026" });
  await expect(card).toContainText("So far$93.00Base$0.02 a mile$74.40ViolationsMax 0, or no bonus0");
  await expect(card).toContainText("On timeGoal 95%: $0.015 a mile80% (4 of 5)+$18.60");
  await expect(card.getByText("48 min late")).toBeHidden();
  await card.getByText("Counted against you (1), excused (1)").click();
  await expect(card.getByText("48 min late")).toBeVisible();
  await expect(card.getByText("Held at the shipper")).toBeVisible();
  await expect(page.getByRole("region", { name: "Decided" })).toContainText(
    "FuelQ4 2026$50.00Next statementFuelQ4 2026Office: Left in NovemberDeclined",
  );
  await expect(page.getByRole("region", { name: "Coming up" })).toContainText(/AnniversaryJan 25.*\$150\.00/);
  await expect(page.getByRole("region", { name: "In review" })).toContainText(
    /Clean inspection.*PendingSafe and on timeQ3 2026\$500\.00/,
  );
  // By the week, and looking back further than it.
  const week = page.getByRole("region", { name: /^Weekly safety, / });
  await expect(week).toContainText(
    /So far\$0\.00For 3 of 7 daysThe most it pays.*Preventable accidentsMax 0 in 90 days, or no bonus[A-Z][a-z]{2} \d+.*1MissedClear Feb 1, 2099/,
  );
  // What the driver can still do for it.
  await card.getByRole("link", { name: `POD needed ${number}` }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Halden");
});
