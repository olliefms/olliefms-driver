import { OllieApiError } from "@olliefms/sdk";

/** Whether the server turned a request down, or asking again unchanged could still work. */
export const refused = (e: Error) =>
  e instanceof OllieApiError &&
  e.status < 500 &&
  ![408, 425, 429].includes(e.status) &&
  e.code !== "idempotency-in-progress";
