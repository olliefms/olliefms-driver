import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";

export const SERVER = "http://localhost:3000";
export const APP = "http://localhost:4173";
export const TOKEN_FILE = "test-results/.owner-token";

/**
 * Signs in once as the server's first owner, whose token stands for the office in the tests. The app asks
 * only for a driver's access, so this sign-in asks for everything by itself.
 */
export default async function setup() {
  const { completeAuthorization, createAuthorizationRequest } = await import("@olliefms/sdk");
  const app = { server: SERVER, clientId: "olliefms-driver" };
  const request = await createAuthorizationRequest({ ...app, redirectUri: `${APP}/callback` });
  const browser = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
  const page = await browser.newPage();
  // The app leaves the code alone: it didn't start this sign-in.
  const back = page.waitForRequest((sent) => sent.url().startsWith(`${APP}/callback?`));
  await page.goto(request.url);
  await page.locator('input[name="username"]').fill("owner");
  await page.locator('input[name="password"]').fill("driver-e2e-owner");
  await page.locator('input[name="password"]').press("Enter");
  const callbackUrl = (await back).url();
  const { access_token } = await completeAuthorization({ ...app, request, callbackUrl });
  mkdirSync("test-results", { recursive: true });
  writeFileSync(TOKEN_FILE, access_token);
  await browser.close();
}
