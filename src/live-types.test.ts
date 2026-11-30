import { describe, expect, it } from "vitest";
import { numberField } from "./domain/value";
import { parseVehicles } from "./services/toyota/vehicle-adapter";

describe("live response adapters", () => {
  it("uses the model when Toyota repeats the VIN as a nickname, preserving real nicknames", () => {
    const vehicles = parseVehicles({
      payload: [
        { vin: "TESTVIN1", nickName: " testvin1 ", modelName: "Toyota hybrid" },
        {
          vin: "TESTVIN2",
          nickName: "Family Toyota",
          modelName: "Toyota hybrid",
        },
      ],
    });
    expect(vehicles.map((vehicle) => vehicle.name)).toEqual([
      "Toyota hybrid",
      "Family Toyota",
    ]);
  });
  it("never replaces empty or malformed garages with package fixtures", () => {
    expect(parseVehicles({ payload: [] })).toEqual([]);
    expect(() => parseVehicles({ payload: {} })).toThrow(/not an array/);
    expect(() => parseVehicles({ payload: [{}] })).toThrow(/without a VIN/);
  });
  it("preserves per-vehicle capability differences and numeric feature flags", () => {
    const vehicles = parseVehicles({
      payload: [
        {
          vin: "TEST1",
          evVehicle: false,
          features: { trips: 1, tirePressure: 1 },
          remoteServiceCapabilities: {
            powerWindowCapable: true,
            headLightCapable: false,
          },
        },
        {
          vin: "TEST2",
          evVehicle: true,
          features: { trips: 0, tripsLite: 1, tirePressure: 0 },
          remoteServiceCapabilities: {
            powerWindowCapable: false,
            headLightCapable: true,
          },
        },
      ],
    });
    expect(vehicles[0].featureFlags.trips).toBe(1);
    expect(vehicles[1].featureFlags.tripsLite).toBe(1);
    expect(vehicles[1].capabilities.powerWindowCapable).toBe(false);
  });
  it("keeps absent telemetry distinct from genuine zero readings", () => {
    expect(numberField(null)).toBeNull();
    expect(numberField({ value: null })).toBeNull();
    expect(numberField({ value: 0 })).toBe(0);
    expect(numberField(NaN)).toBeNull();
  });
});
