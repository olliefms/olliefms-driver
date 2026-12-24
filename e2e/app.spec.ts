import { readFileSync } from "node:fs";
import { expect, type Page, test } from "@playwright/test";
import palettes from "../test/palettes.json" with { type: "json" };
import { driverWithTrip, office, PASSWORD, signIn } from "./people.js";
import { APP, SERVER, TOKEN_FILE } from "./setup.js";

// The small headless browser has no push; the full one does.
test.use({ channel: "chromium" });

/** Stands in for the browser's push service, which these tests can't reach. */
const standIn = () => {
  const kept = () => JSON.parse(sessionStorage.getItem("stand-in") ?? "null");
  const made = () => {
    const { endpoint, key } = kept();
    return {
      endpoint,
      options: { applicationServerKey: Uint8Array.from(key).buffer },
      toJSON: () => ({
        endpoint,
        keys: {
          p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM",
          auth: "tBHItJI5svbpez7KI4CCXg",
        },
      }),
      unsubscribe: async () => {
        sessionStorage.removeItem("stand-in");
        return true;
      },
    };
  };
  Object.assign(PushManager.prototype, {
    getSubscription: async () => (kept() ? made() : null),
    subscribe: async ({ applicationServerKey }: { applicationServerKey: Uint8Array }) => {
      const endpoint = `https://fcm.googleapis.com/fcm/send/${crypto.randomUUID()}`;
      sessionStorage.setItem("stand-in", JSON.stringify({ endpoint, key: [...applicationServerKey] }));
      return made();
    },
  });
};

test("the first sign-in asks once to show alerts on the phone", async ({ page, context }) => {
  await context.grantPermissions(["notifications"], { origin: APP });
  await page.addInitScript(standIn);
  const world = await driverWithTrip();
  await signIn(page, world.username, { asked: true });
  await page.getByRole("button", { name: "Turn on alerts" }).click();
  await expect(page.getByRole("button", { name: "Arrive", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "More" }).click();
  await expect(page.getByText("Alerts on this phone")).toBeVisible();
  await page.getByRole("button", { name: "Test" }).click();
  await expect(page.getByText(/No test alert/)).toBeVisible();
  await page.getByRole("button", { name: "Turn off" }).click();
  await expect(page.getByRole("button", { name: "Turn on alerts" })).toBeVisible();
});

test("Brave's refusal of push comes with what to change", async ({ page, context }) => {
  await context.grantPermissions(["notifications"], { origin: APP });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "brave", { value: {} });
    PushManager.prototype.subscribe = async () => {
      throw new DOMException("Registration failed - push service error", "AbortError");
    };
  });
  const world = await driverWithTrip();
  await signIn(page, world.username, { asked: true });
  await expect(page.getByText("Settings, Apps, Brave, Battery")).toBeVisible();
  await page.getByRole("button", { name: "Turn on alerts" }).click();
  await expect(page.getByRole("alert")).toContainText("Use Google services for push messaging");
  await expect(page.getByRole("button", { name: "Turn on alerts" })).toBeEnabled();
});

test("a demo that refuses alerts lets the driver on without a word", async ({ page, context }) => {
  await context.grantPermissions(["notifications"], { origin: APP });
  await page.addInitScript(standIn);
  await page.route(`${SERVER}/v1/push/subscriptions`, (route) =>
    route.request().method() === "POST"
      ? route.fulfill({
          status: 403,
          headers: { "access-control-allow-origin": "*" },
          json: { type: "https://olliefms.org/problems/demo-blocked", status: 403, title: "Not in the Demo" },
        })
      : route.fallback(),
  );
  const world = await driverWithTrip();
  await signIn(page, world.username, { asked: true });
  await page.getByRole("button", { name: "Turn on alerts" }).click();
  await expect(page.getByRole("button", { name: "Arrive", exact: true })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("a link to /sign-in signs in at once, in place of whoever is here, and only once", async ({
  page,
  context,
}) => {
  const [first, second] = [await driverWithTrip(), await driverWithTrip()];
  const toServer = () => page.waitForURL(`${SERVER}/**`);
  await page.goto("/sign-in");
  await toServer();
  await page.goBack();
  await expect(page.getByRole("button", { name: /^Sign in/ })).toBeEnabled();
  expect(page.url()).toBe(`${APP}/`);

  await signIn(page, first.username);
  const trip = (world: typeof first) => page.getByText(`T-${world.tag}`).first();
  await expect(trip(first)).toBeVisible();
  // The server knows this browser as somebody else by now, or not at all.
  await context.clearCookies();
  await page.goto("/sign-in/");
  await toServer();
  // Not finished: the first driver goes on.
  await page.goBack();
  await expect(trip(first)).toBeVisible();
  await page.goto("/sign-in");
  await toServer();
  await page.locator('input[name="username"]').fill(second.username);
  await page.locator('input[name="password"]').fill(PASSWORD);
  await page.locator('input[name="password"]').press("Enter");
  await page.waitForURL(`${APP}/**`);
  const notNow = page.getByRole("button", { name: "Not now" });
  await expect(notNow.or(trip(second)).first()).toBeVisible();
  if (await notNow.isVisible()) await notNow.click();
  await expect(trip(second)).toBeVisible();

  // The same driver again keeps what is on the phone, and so do other tabs.
  const id = () =>
    page.evaluate(
      () => Object.entries(localStorage).find(([key]) => key.startsWith("olliefms-driver.sign-in-id"))?.[1],
    );
  const was = await id();
  const back = page.waitForURL(`${APP}/callback**`);
  await page.goto("/sign-in");
  await back;
  await expect(trip(second)).toBeVisible();
  expect(await id()).toBe(was);

  // What isn't sent yet is said before anybody else takes over.
  await page.route(`${SERVER}/v1/trips/**`, (route) =>
    route.request().method() === "GET" ? route.fallback() : route.abort(),
  );
  await page.getByRole("button", { name: "Arrive", exact: true }).click();
  await expect(page.getByRole("link", { name: "1 waiting to send" })).toBeVisible();
  await page.goto("/sign-in");
  await expect(page.getByText("1 entry isn't sent yet.")).toBeVisible();
  await page.getByRole("button", { name: /^Go on as/ }).click();
  await expect(page.getByRole("link", { name: "1 waiting to send" })).toBeVisible();
  await page.goto("/sign-in");
  await context.clearCookies();
  await page.getByRole("button", { name: "Sign in again" }).click();
  await toServer();
  await page.goBack();
  await expect(page.getByRole("link", { name: "1 waiting to send" })).toBeVisible();
  await page.unroute(`${SERVER}/v1/trips/**`);
  await page.reload();
  await expect(page.getByRole("button", { name: "Depart", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "1 waiting to send" })).toHaveCount(0);

  // Without a server it opens as it was.
  await page.route(`${SERVER}/.well-known/**`, (route) => route.abort());
  await page.goto("/sign-in");
  await expect(trip(second)).toBeVisible();
});

test("an iPhone signed in by a link is still told to put the app on its Home Screen, once", async ({
  browser,
}) => {
  const context = await browser.newContext({
    baseURL: APP,
    userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1",
  });
  const page = await context.newPage();
  const world = await driverWithTrip();
  await page.goto("/sign-in");
  await page.waitForURL(`${SERVER}/**`);
  await page.locator('input[name="username"]').fill(world.username);
  await page.locator('input[name="password"]').fill(PASSWORD);
  await page.locator('input[name="password"]').press("Enter");
  await expect(page.getByRole("heading", { name: "Put the app on your phone" })).toBeVisible();
  await expect(page.getByText("Tap Add to Home Screen, then Add.")).toBeVisible();
  await page.getByRole("button", { name: "Not now" }).click();
  await expect(page.getByRole("button", { name: "Arrive", exact: true })).toBeVisible();
  await page.goto("/sign-in");
  await expect(page.getByRole("button", { name: "Arrive", exact: true })).toBeVisible();
  await context.close();
});

test("alerts that the server dropped come back, and the first page says when they can't", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["notifications"], { origin: APP });
  await page.addInitScript(standIn);
  const world = await driverWithTrip();
  await signIn(page, world.username, { asked: true });
  await page.getByRole("button", { name: "Turn on alerts" }).click();
  await expect(page.getByRole("button", { name: "Arrive", exact: true })).toBeVisible();
  const stopped = page.getByText("Alerts stopped on this phone");
  await expect(stopped).toBeHidden();

  const known = (drop = false) =>
    page.evaluate(
      async ([server, drop]) => {
        const key = Object.keys(localStorage).find((one) => one.startsWith("olliefms-driver.tokens"));
        const { access_token } = JSON.parse(localStorage.getItem(key ?? "") ?? "");
        const ask = (path: string, method = "GET") =>
          fetch(`${server}/v1/push/subscriptions${path}`, {
            method,
            headers: { authorization: `Bearer ${access_token}` },
          });
        const { items } = await (await ask("")).json();
        if (drop) await ask(`/${items[0].id}`, "DELETE");
        return items.map(({ endpoint }: { endpoint: string }) => endpoint);
      },
      [SERVER, drop] as const,
    );
  const [first] = await known(true);
  // Looked at more than once: a check already on its way when the server dropped it finds nothing wrong.
  await expect
    .poll(
      async () => {
        await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange", { bubbles: true })));
        return (await known()).filter((one: string) => one !== first).length;
      },
      { intervals: [500] },
    )
    .toBe(1);
  await expect(stopped).toBeHidden();

  await context.clearPermissions();
  await page.evaluate(() => sessionStorage.removeItem("stand-in"));
  await page.reload();
  await expect(stopped).toBeVisible();
});

test("the installed service worker shows a push and opens its trip", async ({ page, context }) => {
  await context.grantPermissions(["notifications"], { origin: APP });
  const world = await driverWithTrip();
  await signIn(page, world.username);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => context.serviceWorkers().length).toBe(1);
  const [worker] = context.serviceWorkers();
  const shown = await worker?.evaluate(async (id) => {
    // The compiler knows pages, not service workers.
    // biome-ignore lint/suspicious/noExplicitAny: as above
    const scope = self as any;
    const data = JSON.stringify({ id: 1, title: "New trip", body: "First stop", path: `/trips/${id}` });
    scope.dispatchEvent(new scope.PushEvent("push", { data }));
    await new Promise((resolve) => setTimeout(resolve, 500));
    const [notice] = await scope.registration.getNotifications();
    if (notice)
      scope.dispatchEvent(new scope.NotificationEvent("notificationclick", { notification: notice }));
    return notice?.title;
  }, world.trip.id);
  expect(shown).toBe("New trip");
  expect(await page.evaluate(async () => (await caches.match("/last-alert"))?.text())).toMatch(/^\d{13}$/);
  await expect(page).toHaveURL(new RegExp(`/trips/${world.trip.id}$`));
});

test("a browser that offers it installs the app before the sign-in", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => {
    const offer = Object.assign(new Event("beforeinstallprompt"), {
      prompt: async () => {
        dispatchEvent(new Event("appinstalled"));
        return { outcome: "accepted" };
      },
    });
    dispatchEvent(offer);
  });
  await page.getByRole("button", { name: "Install" }).click();
  await expect(page.getByText("Open it from your Home Screen.")).toBeVisible();
});

test("what a browser needs to install the app is there", async ({ request }) => {
  const manifest = await (await request.get("/manifest.webmanifest")).json();
  expect(manifest).toMatchObject({ display: "standalone", start_url: "/", scope: "/" });
  for (const { src } of manifest.icons)
    expect((await request.get(src)).headers()["content-type"]).toBe("image/png");
  expect((await request.get("/sw.js")).ok()).toBe(true);
});

test.describe("on an iPhone", () => {
  test.use({
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1",
  });
  test("the Home Screen comes before the sign-in", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Put the app on your phone" })).toBeVisible();
    await expect(page.getByText("Add to Home Screen, then Add")).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign in here instead" })).toBeVisible();
  });
});

const unsentOne = async (page: Page, username: string) => {
  await signIn(page, username);
  await page.route("**/v1/trips/*/stops/*", (route) => route.abort());
  await page.getByRole("button", { name: "Arrive", exact: true }).click();
  await expect(page.getByText("1 waiting to send")).toBeVisible();
};

test("signing out says what would be lost, and leaves nothing for the next person", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["notifications"], { origin: APP });
  await page.addInitScript(standIn);
  const world = await driverWithTrip();
  await unsentOne(page, world.username);
  // A photo taken and not sent goes too.
  await page.getByRole("link", { name: "Scan" }).click();
  await page.getByLabel(/^Take photo/).setInputFiles("public/icon-192.png");
  await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible();
  await page.getByRole("link", { name: "More" }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByText("2 entries aren't sent yet.")).toBeVisible();
  await page.getByRole("button", { name: "Sign out anyway" }).click();
  await expect(page.getByRole("button", { name: /^Sign in/ })).toBeVisible();
  const left = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const opening = indexedDB.open("olliefms-driver");
      opening.onsuccess = () => resolve(opening.result);
    });
    const count = (name: string) =>
      new Promise<number>((resolve) => {
        const asked = db.transaction(name).objectStore(name).count();
        asked.onsuccess = () => resolve(asked.result);
      });
    return {
      kept: await count("kept"),
      outbox: await count("outbox"),
      pages: await count("pages"),
      keys: Object.keys(localStorage),
    };
  });
  // The company is what the sign-in page tells anyone.
  expect(left).toEqual({ kept: 0, outbox: 0, pages: 0, keys: ["olliefms-driver.company"] });
});

test("an account with no driver is told so", async ({ page }) => {
  const username = `nobody-${crypto.randomUUID().slice(0, 8)}`;
  await office("POST", "idp/users", { username, password: PASSWORD, roles: ["driver"] });
  await signIn(page, username);
  await expect(page.getByRole("heading", { name: "This app is for drivers" })).toBeVisible();
});

test("the page before sign-in wears the company's name, logo and color, also when the server can't say", async ({
  page,
}) => {
  const logoUrl = `/brand/logo/${"a".repeat(64)}.png`;
  const cors = { "access-control-allow-origin": "*" };
  await page.route(`${SERVER}/v1/brand`, (route) =>
    route.fulfill({
      headers: cors,
      json: { brand: { name: "Summit Freight", mainColor: "#c8102e", logoUrl } },
    }),
  );
  await page.route(`${SERVER}${logoUrl}`, (route) => route.fulfill({ path: "public/icon-192.png" }));
  await page.goto("/");
  const brand = page.locator(".brand");
  await expect(brand).toHaveText("Summit Freight");
  await expect(brand.locator("img")).toHaveAttribute("src", SERVER + logoUrl);
  await expect(page.getByRole("button", { name: /^Sign in/ })).toBeVisible();
  const main = () =>
    page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--nav").trim());
  await expect.poll(main).toBe("#c8102e");
  await page.unroute(`${SERVER}/v1/brand`);
  await page.route(`${SERVER}/v1/brand`, (route) => route.abort());
  await page.reload();
  await expect(brand).toHaveText("Summit Freight");
});

test.describe(() => {
  // It would answer for config.json itself, past the stand-in below.
  test.use({ serviceWorkers: "block" });

  test("leads to the office app where its address is set, but not from the installed app", async ({
    page,
  }) => {
    const office = "https://office.example.com/";
    await page.goto("/");
    await expect(page.getByRole("button", { name: /^Sign in/ })).toBeVisible();
    await expect(page.getByRole("link", { name: "Office app" })).toHaveCount(0);
    await page.route("**/config.json", async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...(await response.json()), officeApp: office } });
    });
    await page.reload();
    await expect(page.getByRole("link", { name: "Office app" })).toHaveAttribute("href", office);
    await page.addInitScript(() => {
      const real = window.matchMedia.bind(window);
      window.matchMedia = (query) => (query.includes("standalone") ? real("all") : real(query));
    });
    await page.reload();
    await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Office app" })).toHaveCount(0);
  });
});

test("says so where no company has the address, and offers no sign-in or install", async ({ page }) => {
  await page.route(`${SERVER}/v1/brand`, (route) =>
    route.fulfill({ status: 404, body: "", headers: { "access-control-allow-origin": "*" } }),
  );
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "There is no company at this address." })).toBeVisible();
  await expect(page.getByRole("button", { name: /Sign in/ })).toHaveCount(0);
  await expect(page.getByText("Put the app on your phone")).toHaveCount(0);
  await page.unroute(`${SERVER}/v1/brand`);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("button", { name: /Sign in/ })).toBeVisible();
});

test("on a slow signal the page doesn't wait for the company, and shows it once it is told", async ({
  page,
}) => {
  await page.route(`${SERVER}/v1/brand`, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 5_000));
    await route.fulfill({
      headers: { "access-control-allow-origin": "*" },
      json: { brand: { name: "Summit Freight", mainColor: null, logoUrl: null } },
    });
  });
  await page.goto("/");
  await expect(page.getByRole("button", { name: /Sign in/ })).toBeEnabled();
  await expect(page.locator(".brand:not(.unknown)")).toHaveText("OllieFMS Driver");
  await expect(page.locator(".brand")).toHaveText("Summit Freight", { timeout: 10_000 });
});

test("a sign-in that ends by itself leaves the page in the company's color", async ({ page }) => {
  const world = await driverWithTrip();
  // Not set on the server, which other tests share.
  await page.route(`${SERVER}/v1/me`, async (route) => {
    const response = await route.fetch();
    const me = await response.json();
    await route.fulfill({ response, json: { ...me, brand: { ...me.brand, mainColor: "#c8102e" } } });
  });
  await signIn(page, world.username);
  await expect(page.locator(".shell > header")).toHaveCSS("background-color", "rgb(200, 16, 46)");
  await page.route(`${SERVER}/v1/**`, (route) =>
    route.fulfill({ status: 401, json: { status: 401 }, headers: { "access-control-allow-origin": "*" } }),
  );
  await page.route(`${SERVER}/**/token`, (route) =>
    route.fulfill({
      status: 400,
      json: { error: "invalid_grant" },
      headers: { "access-control-allow-origin": "*" },
    }),
  );
  await page.reload();
  await expect(page.getByText("You were signed out.")).toBeVisible();
  await expect(page.locator(".brand")).toHaveCSS("background-color", "rgb(200, 16, 46)");
});

test("the app wears the company's color and logo", async ({ page }) => {
  const world = await driverWithTrip();
  await office("PATCH", "system/brand", { mainColor: "#c8102e" });
  const logo = await fetch(`${SERVER}/v1/system/brand/logo`, {
    method: "PUT",
    headers: { authorization: `Bearer ${readFileSync(TOKEN_FILE, "utf8")}`, "content-type": "image/png" },
    body: readFileSync("public/icon-192.png"),
  });
  expect(logo.ok, await logo.text()).toBe(true);
  try {
    await signIn(page, world.username);
    await expect(page.locator(".shell > header")).toHaveCSS("background-color", "rgb(200, 16, 46)");
    const image = page.locator("header img");
    await expect(image).toBeVisible();
    await expect.poll(() => image.evaluate((one: HTMLImageElement) => one.naturalWidth)).toBeGreaterThan(0);
  } finally {
    await office("PATCH", "system/brand", { mainColor: null });
    await office("DELETE", "system/brand/logo");
  }
});

test("the app wears the company's whole palette, by day and night, and with no signal", async ({
  page,
  context,
}) => {
  const world = await driverWithTrip();
  const { yellow } = palettes;
  const brand = { name: "Summit Freight", logoUrl: null, ...yellow };
  // Stood in for, because the server these tests run against doesn't work palettes out yet.
  await page.route(`${SERVER}/v1/brand`, (route) =>
    route.fulfill({ headers: { "access-control-allow-origin": "*" }, json: { brand } }),
  );
  await page.route(`${SERVER}/v1/me`, async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), brand } });
  });
  const painted = (name: string) =>
    page.evaluate((one) => getComputedStyle(document.documentElement).getPropertyValue(one).trim(), name);
  const bar = page.locator('meta[name="theme-color"]');
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/");
  await expect(page.locator(".brand")).toHaveCSS("background-color", "rgb(255, 209, 0)");
  await expect(page.locator(".brand")).toHaveCSS("color", "rgb(0, 0, 0)");
  await expect(bar).toHaveAttribute("content", "#ffd100");

  await signIn(page, world.username, { asked: true });
  // Signed in, on a page that has the band too.
  const notNow = page.getByRole("button", { name: "Not now" });
  await expect(notNow).toBeVisible();
  await expect(bar).toHaveAttribute("content", "#ffd100");
  await notNow.click();
  const arrive = page.getByRole("button", { name: "Arrive", exact: true });
  await expect(arrive).toHaveCSS("background-color", "rgb(255, 209, 0)");
  await expect(arrive).toHaveCSS("color", "rgb(0, 0, 0)");
  await expect(bar).toHaveAttribute("content", yellow.palette.light.nav);
  expect(await painted("--background")).toBe(yellow.palette.light.background);
  await page.emulateMedia({ colorScheme: "dark" });
  await expect.poll(() => painted("--background")).toBe(yellow.palette.dark.background);

  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.unroute(`${SERVER}/v1/me`);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText("No signal")).toBeVisible();
  expect(await painted("--button")).toBe(yellow.palette.dark.button);
});

test("a new alert comes up in the open app, once, and leads to its trip", async ({ page, context }) => {
  await context.grantPermissions(["notifications"], { origin: APP });
  const world = await driverWithTrip();
  await signIn(page, world.username);
  await expect(page.getByRole("button", { name: "Arrive", exact: true })).toBeVisible();
  const strip = page.locator(".arrived");
  await expect(strip).toBeEmpty();

  const { trip, tag } = world;
  await office("PATCH", `trips/${trip.id}`, { notes: "Bring straps." });
  await expect(strip).toContainText(`T-${tag} changed`, { timeout: 15_000 });
  // The phone's own copies, one of them of a later alert.
  const shown = () =>
    page.evaluate(async () => {
      const worker = await navigator.serviceWorker.ready;
      return (await worker.getNotifications()).map(({ data }) => data.id);
    });
  await page.evaluate(async () => {
    const worker = await navigator.serviceWorker.ready;
    for (const id of [1, 1e12]) await worker.showNotification("Copy", { tag: `${id}`, data: { id } });
  });
  await expect.poll(shown).toHaveLength(2);
  await strip.getByRole("button", { name: "Close" }).click();
  await expect(strip).toBeEmpty();
  await expect.poll(shown).toEqual([1e12]);
  await page.reload();
  await expect(page.getByRole("link", { name: /^Alerts/ })).toContainText("1");
  await expect(strip).toBeEmpty();

  await office("PATCH", `trips/${trip.id}`, { notes: "Bring chains." });
  await strip.getByRole("link", { name: `T-${tag} changed` }).click({ timeout: 15_000 });
  await expect(page).toHaveURL(`${APP}/trips/${trip.id}`);
  await expect(strip).toBeEmpty();
  await expect(page.getByRole("link", { name: /^Alerts/ })).toContainText("1");
});
