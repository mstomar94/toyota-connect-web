import { describe, expect, it } from "vitest";
import { healthReportReadings, telemetryDetails } from "./details-model";

describe("Health popup presentation", () => {
  it("uses telemetry-only readings and timestamp with zero and returned units preserved", () => {
    const result = telemetryDetails(
      {
        payload: {
          lastTimestamp: "2026-11-26T08:00:00Z",
          odometer: { value: 0, unit: "mi" },
          fuelLevel: 0,
          distanceToEmpty: { value: 0, unit: "mi" },
        },
      },
      false,
    );
    expect(result.reportedAt).toBe("2026-11-26T08:00:00Z");
    expect(result.readings.map(({ value, unit }) => ({ value, unit }))).toEqual(
      [
        { value: "0", unit: "mi" },
        { value: "0", unit: "%" },
        { value: "0", unit: "mi" },
      ],
    );
  });
  it("shows EV battery independently without substituting a fuel level", () => {
    expect(
      telemetryDetails(
        { payload: { fuelLevel: 80, evParameters: { batteryPercentage: 0 } } },
        true,
      ).readings[1],
    ).toEqual({ label: "Battery level", value: "0", unit: "%" });
    expect(
      telemetryDetails({ payload: { fuelLevel: 80 } }, true).readings[1].value,
    ).toBeNull();
  });
  it("keeps absent flags and malformed measurements unknown and never invents missing units", () => {
    const result = telemetryDetails(
      {
        payload: {
          lastTimestamp: "invalid",
          odometer: { value: 1 },
          distanceToEmpty: { value: null },
          displayNextService: false,
          displayDistanceToEmpty: null,
        },
      },
      false,
    );
    expect(result.reportedAt).toBeNull();
    expect(result.readings[0].unit).toBe("");
    expect(result.readings[2].value).toBeNull();
    expect(result.preferences.map((item) => item.value)).toEqual([null, false]);
    expect(result.efficiency.value).toBeNull();
    expect(telemetryDetails(null, false).preferences).toEqual([]);
  });
  it("retains zero coordinates but rejects absent, non-finite and out-of-range locations", () => {
    const zero = telemetryDetails(
      { payload: { vehicleLocation: { latitude: 0, longitude: "0" } } },
      false,
    );
    expect([zero.latitude, zero.longitude]).toEqual([0, 0]);
    for (const location of [
      { latitude: null, longitude: "" },
      { latitude: 91, longitude: -181 },
      { latitude: false, longitude: "invalid" },
    ]) {
      const result = telemetryDetails(
        { payload: { vehicleLocation: location } },
        false,
      );
      expect([result.latitude, result.longitude]).toEqual([null, null]);
    }
  });
  it("preserves report snapshot strings and units without reusing telemetry or treating missing data as zero", () => {
    expect(
      healthReportReadings({
        payload: {
          vehicleStatus: {
            fuelLevel: { value: "0", unit: "%" },
            distanceDriven: { value: 0, unit: "KM" },
            distanceToEmpty: { value: null },
          },
        },
      }),
    ).toEqual([
      { label: "Fuel level", value: "0", unit: "%" },
      { label: "Distance driven", value: "0", unit: "KM" },
      { label: "Range", value: null, unit: "" },
    ]);
    expect(
      healthReportReadings(null).every((reading) => reading.value === null),
    ).toBe(true);
  });
});
