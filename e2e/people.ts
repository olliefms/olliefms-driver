import { readFileSync } from "node:fs";
import { expect, type Page } from "@playwright/test";
import { APP, SERVER, TOKEN_FILE } from "./setup.js";

export const PASSWORD = "a long enough password 42";

/** Does something to the server as the office would. */
export async function office(method: string, path: string, body?: unknown) {
  const answer = await fetch(`${SERVER}/v1/${path}`, {
    method,
    headers: {
      authorization: `Bearer ${readFileSync(TOKEN_FILE, "utf8")}`,
      ...(body ? { "content-type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const said = await answer.text();
  expect(answer.ok, `${method} ${path}: ${said}`).toBe(true);
  return said ? JSON.parse(said) : undefined;
}

export const at = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString();

/** A driver with an account, a truck, and a trip of two stops sent to them, made as an office would. */
export async function driverWithTrip({ dispatched = true, role = "driver" } = {}) {
  const tag = crypto.randomUUID().slice(0, 8);
  const username = `driver-${tag}`;
  const user = await office("POST", "idp/users", {
    username,
    password: PASSWORD,
    roles: [role],
    allowPrivileged: role === "owner",
  });
  const driver = await office("POST", "drivers", {
    name: `Dale ${tag}`,
    licenseExpiresOn: "2099-01-01",
    medicalCardExpiresOn: "2099-01-01",
  });
  await office("PATCH", `drivers/${driver.id}`, { principalId: user.principalId });
  const truck = await office("POST", "trucks", { unitNumber: `12-${tag}` });
  const facility = (name: string, city: string, state: string, lat: number, lng: number, more = {}) =>
    office("POST", "facilities", {
      name: `${name} ${tag}`,
      address: { line1: "2150 Channel Ave", city, state, postalCode: "38113" },
      lat,
      lng,
      ...more,
    });
  const [ridgeway, halden, tolliver] = await Promise.all([
    facility("Ridgeway", "Louisville", "KY", 38.2, -85.76),
    facility("Halden", "Memphis", "TN", 35.08, -90.08, {
      driverInstructions: "Check in at the north gate.",
      contacts: [{ name: "Pat Moreno", role: "Receiving", phone: "901-555-0117", forDrivers: true }],
    }),
    facility("Tolliver", "West Memphis", "AR", 35.14, -90.18),
  ]);
  const stop = (facilityId: string, hours: number, more = {}) => ({
    kind: "relay",
    facilityId,
    appointmentStart: at(hours),
    ...more,
  });
  const trip = await office("POST", "trips", {
    tripNumber: `T-${tag}`,
    driverId: driver.id,
    truckId: truck.id,
    loadedMiles: 380,
    notes: "Keep the reefer at 34.",
    stops: [stop(ridgeway.id, 1), stop(halden.id, 9, { notes: "Dock 14." })],
  });
  if (dispatched) await office("PUT", `trips/${trip.id}/dispatch`);
  const read = () => office("GET", `trips/${trip.id}`);
  return { tag, username, user, driver, truck, trip, ridgeway, halden, tolliver, stop, read };
}

/** The same driver, sitting in their truck with one trailer behind it. */
export async function driverInTruck() {
  const world = await driverWithTrip();
  await office("PUT", `trucks/${world.truck.id}/roster`, { driverIds: [world.driver.id] });
  const trailer = (unit: string) =>
    office("POST", "trailers", { unitNumber: `${unit}-${world.tag}`, type: "reefer" });
  const [first, second] = await Promise.all([trailer("R1"), trailer("R2")]);
  await office("PUT", `trucks/${world.truck.id}/trailers`, { trailerIds: [first.id] });
  const hooked = async () => (await office("GET", `trucks/${world.truck.id}`)).trailerIds;
  return { ...world, first, second, hooked };
}

/** `asked` leaves the app at its question about alerts, which a browser that can show them is asked once. */
export async function signIn(page: Page, username: string, { asked = false } = {}) {
  await page.goto("/");
  await page.getByRole("button", { name: /^Sign in/ }).click();
  await page.waitForURL(`${SERVER}/**`);
  await page.locator('input[name="username"]').fill(username);
  await page.locator('input[name="password"]').fill(PASSWORD);
  await page.locator('input[name="password"]').press("Enter");
  await page.waitForURL(`${APP}/**`);
  const notNow = page.getByRole("button", { name: "Not now" });
  const open = page
    .getByRole("link", { name: "More" })
    .or(page.getByRole("heading", { name: /for drivers/ }));
  await expect(notNow.or(open).first()).toBeVisible();
  if (!asked && (await notNow.isVisible())) await notNow.click();
}
