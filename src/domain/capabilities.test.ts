import { describe, expect, it } from "vitest";
import type { LiveVehicle } from "./vehicle";
import {
  canReadAutomatically,
  canReadOperation,
  remoteCapabilities,
  tripCapabilities,
} from "./capabilities";

const operation = {
  supported: true,
  write: false,
  requiresVehicle: true,
  parameters: [],
};
const vehicle: LiveVehicle = {
  vin: "TEST",
  name: "Test Toyota",
  grade: "",
  registration: null,
  year: null,
  generation: null,
  hwType: null,
  asiCode: null,
  electric: false,
  image: null,
  capabilities: {},
  featureFlags: {},
};

describe("read-only capability rules", () => {
  it("requires declared support and vehicle scope, even when a write becomes supported", () => {
    expect(canReadOperation(operation, true)).toBe(true);
    expect(canReadOperation(operation, false)).toBe(false);
    expect(
      canReadOperation({ ...operation, requiresVehicle: false }, false),
    ).toBe(true);
    expect(canReadOperation({ ...operation, write: true }, true)).toBe(false);
    expect(canReadOperation({ ...operation, supported: false }, true)).toBe(
      false,
    );
    expect(canReadOperation(undefined, true)).toBe(false);
  });
  it("requires explicit form submission rather than automatically guessing parameters", () => {
    const parameterized = {
      ...operation,
      parameters: [{ name: "startDate", required: true }],
    };
    expect(canReadOperation(parameterized, true)).toBe(true);
    expect(canReadAutomatically(parameterized, true)).toBe(false);
    expect(canReadAutomatically(operation, true)).toBe(true);
  });
  it("keeps native trip flags independent and does not coerce string or boolean flags", () => {
    expect(
      tripCapabilities({
        ...vehicle,
        featureFlags: { tripsLite: 1, trips: 0 },
      }),
    ).toEqual({ operation: "ev-trips", driverScore: false });
    expect(
      tripCapabilities({
        ...vehicle,
        featureFlags: { tripsLite: "1", trips: 1 },
      }),
    ).toEqual({ operation: "ev-trips", driverScore: true });
    expect(
      tripCapabilities({
        ...vehicle,
        featureFlags: { tripsLite: true, trips: true },
      }),
    ).toEqual({ operation: "ev-trips", driverScore: false });
    expect(tripCapabilities(null)).toEqual({
      operation: "ev-trips",
      driverScore: false,
    });
  });
  it("selects the native history version from driving data rather than flags or powertrain", () => {
    for (const featureFlags of [
      { trips: 0, tripsLite: 0 },
      {},
      { trips: "1", tripsLite: null },
      { trips: 2, tripsLite: -1 },
    ])
      expect(tripCapabilities({ ...vehicle, featureFlags }).operation).toBe(
        "ev-trips",
      );
    expect(
      tripCapabilities(
        {
          ...vehicle,
          featureFlags: { trips: 1, tripsLite: 1 },
        },
        true,
      ),
    ).toEqual({ operation: "trips", driverScore: true });
    expect(
      tripCapabilities({ ...vehicle, electric: true }, true).operation,
    ).toBe("trips");
  });
  it("maps explicit native remote capabilities without implying command authorization", () => {
    const capabilities = remoteCapabilities({
      ...vehicle,
      capabilities: {
        dlockUnlockCapable: true,
        powerWindowCapable: false,
        climateScheduleCapable: true,
      },
    });
    expect(capabilities).toEqual({
      lock: true,
      engine: false,
      climate: false,
      hazard: false,
      windows: false,
      trunk: false,
      climateSchedules: true,
    });
  });
});
