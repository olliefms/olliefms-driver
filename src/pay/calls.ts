import { type OllieClient, OPERATIONS, type OperationId, type RequestOptions } from "@olliefms/sdk";

// The SDK in vendor/ is from before these calls. Described to it here, they go out like any other: signed,
// tried again and with the same errors. Delete this once the SDK has them.
// Those who may read a driver's statements may read these.
const read = { ...OPERATIONS["settlements.pdf"] };
const ADDED = {
  "drivers.daysAway.list": { ...read, path: "/v1/drivers/{id}/days-away", response: "json" },
  "drivers.daysAway.pdf": { ...read, path: "/v1/drivers/{id}/days-away/pdf" },
  "drivers.bonuses": { ...read, path: "/v1/drivers/{id}/bonuses", response: "json" },
};
for (const [id, one] of Object.entries(ADDED))
  if (!(id in OPERATIONS)) Object.assign(OPERATIONS, { [id]: one });

export const call = <T>(
  client: OllieClient,
  id: keyof typeof ADDED,
  driver: string,
  query: object,
  options?: RequestOptions,
) =>
  client.transport.call(id as OperationId, { path: { id: driver }, query } as never, options) as Promise<T>;

/** For what Pay waits for before it shows the statements, so that nothing moves under the thumb. */
export const QUICK: RequestOptions = { timeoutMs: 8_000, retry: false };
