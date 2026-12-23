import type { Stop, Trip } from "../src/trips/model.js";

export const stop = (id: string, more: Partial<Stop> = {}): Stop =>
  ({
    id,
    type: "delivery",
    name: id,
    label: null,
    facility: {
      id: `f-${id}`,
      name: id,
      city: id,
      state: "TN",
      address: { line1: "1 Main St", city: id, state: "TN" },
      contacts: [],
      driverInstructions: null,
    },
    timezone: "America/Chicago",
    appointmentKind: "appointment",
    serviceType: null,
    reference: null,
    appointmentStart: null,
    appointmentEnd: null,
    unscheduled: false,
    load: null,
    notes: null,
    eta: null,
    actualArrival: null,
    actualDeparture: null,
    skipped: false,
    etaOpensAt: null,
    facilityIssues: [],
    ...more,
  }) as unknown as Stop;

export const trip = (stops: Stop[], more: Partial<Trip> = {}): Trip =>
  ({
    id: "t",
    tripNumber: "4471",
    status: "dispatched",
    notes: null,
    truck: null,
    trailers: [],
    stops,
    ...more,
  }) as unknown as Trip;
