import { expect, test } from "@playwright/test";
import { driverWithTrip, signIn } from "./people.js";
const SOON = { timeout: 15_000 };
test("without signal, times are kept through a restart and sent in order later", async ({
  page,
  context,
}) => {
  const world = await driverWithTrip();
  const log: string[] = [];
  const t0 = Date.now();
  page.on("console", (m) => log.push(`${Date.now() - t0} ${m.type()} ${m.text().slice(0, 200)}`));
  page.on("pageerror", (e) => log.push(`${Date.now() - t0} ERR ${e.message}`));
  const cdp = await context.newCDPSession(page);
  await signIn(page, world.username);
  await expect(page.getByRole("button", { name: "Arrive", exact: true })).toBeVisible();
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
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
  log.push(`${Date.now() - t0} RELOAD`);
  await page.reload();
  await page.getByRole("heading", { name: `Halden ${world.tag}` }).waitFor({ timeout: 15000 }).catch(async () => {
    const kept = await page.evaluate(() => new Promise((ok) => { const o = indexedDB.open("olliefms-driver", 3); o.onsuccess = () => { const g = o.result.transaction("kept").objectStore("kept").get("copy"); g.onsuccess = () => ok(JSON.stringify(g.result, (k, v) => (k === "data" ? 1 : v))?.slice(0, 3000)); }; }));
    console.log("STUCK rate", test.info().repeatEachIndex % 4, "\n", (await page.innerText("body")).slice(0, 600), "\nKEPT", kept, "\nLOG", log.slice(-25).join("\n"));
  });
  await expect(page.getByRole("heading", { name: `Halden ${world.tag}` })).toBeVisible(SOON);
  await expect(page.getByText("2 waiting to send")).toBeVisible();
  expect((await world.read()).stops[0].actualArrival).toBeNull();
  await context.setOffline(false);
  await expect(page.getByText("All sent")).toBeVisible(SOON);
  const [first] = (await world.read()).stops;
  expect(first.actualArrival).toBeTruthy();
  expect(first.actualDeparture).toBeTruthy();
});

