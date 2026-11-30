import { describe, expect, it } from "vitest";
import { reportTimestamp } from "../../domain/time";
import { hasReturnedContent } from "../../services/toyota/response";
import { overviewSnapshot } from "../../services/toyota/vehicle-readings";
import { appointmentCount, dealerSummary } from "./model";

describe("Overview live-data presentation", () => {
  it("preserves zero, backend units, and each metric's own source timestamp", () => {
    const stateTime = "2026-11-27T06:52:48Z";
    const telemetryTime = "2026-11-26T08:00:00+05:30";
    const result = overviewSnapshot(
      {
        payload: {
          occurrenceDate: stateTime,
          telemetry: {
            fugage: { value: 0, unit: "%" },
            rage: { value: 100, unit: "mi" },
          },
        },
      },
      {
        payload: {
          lastTimestamp: telemetryTime,
          fuelLevel: { value: 99 },
          odometer: { value: 0, unit: "mi" },
        },
      },
      false,
    );
    expect(result.energy).toEqual({
      value: 0,
      unit: "%",
      source: "Vehicle status",
      reportedAt: stateTime,
    });
    expect(result.range.unit).toBe("mi");
    expect(result.odometer).toEqual({
      value: 0,
      unit: "mi",
      source: "Telemetry",
      reportedAt: telemetryTime,
    });
  });
  it("reads EV battery independently and never substitutes a fuel reading", () => {
    const result = overviewSnapshot(
      { payload: { telemetry: { fugage: { value: 90 } } } },
      { payload: { evParameters: { batteryPercentage: 0 } } },
      true,
    );
    expect(result.energy.value).toBe(0);
    expect(result.energy.source).toBe("Telemetry");
    expect(result.energy.reportedAt).toBeNull();
    expect(
      overviewSnapshot(
        { payload: { telemetry: { fugage: { value: 90 } } } },
        null,
        true,
      ).energy.value,
    ).toBeNull();
  });
  it("uses successful telemetry when status is absent or malformed and never invents a report time", () => {
    const result = overviewSnapshot(
      {
        payload: {
          occurrenceDate: "invalid",
          telemetry: { rage: { value: "" } },
        },
      },
      {
        payload: {
          distanceToEmpty: { value: 35, unit: "km" },
          lastTimestamp: "2026-11-27T08:00:00Z",
        },
      },
      false,
    );
    expect(result.range.value).toBe(35);
    expect(result.range.source).toBe("Telemetry");
    expect(result.statusReportedAt).toBeNull();
    expect(result.energy.value).toBeNull();
    expect(result.odometer.source).toBeNull();
  });
  it("rejects invalid and timezone-ambiguous report dates", () => {
    expect(reportTimestamp("not a date")).toBeNull();
    expect(reportTimestamp("2026-11-27T08:00:00")).toBeNull();
    expect(reportTimestamp(null)).toBeNull();
    expect(reportTimestamp("2026-11-27T08:00:00Z")).toBe(
      "2026-11-27T08:00:00Z",
    );
  });
  it("uses known dealer fields and distinguishes an empty response from an unfamiliar record", () => {
    expect(
      dealerSummary({
        payload: {
          dealerName: "Test partner",
          address: "Returned address",
          address1: "Duplicate",
          city: "Test city",
          servicePhoneNumber: "service",
          phone: "sales",
          internalCode: "hidden from summary",
        },
      }),
    ).toEqual({
      name: "Test partner",
      address: "Returned address",
      locality: "Test city",
      phone: "service",
      hasDetails: true,
    });
    expect(dealerSummary({ payload: [] }).hasDetails).toBe(false);
    expect(
      dealerSummary({
        payload: [{ dealerName: "Returned dealer", phone: "contact" }],
      }).name,
    ).toBe("Returned dealer");
    expect(dealerSummary({ payload: { unknown: true } }).hasDetails).toBe(true);
  });
  it("counts explicit appointment collections without treating arbitrary objects as appointments", () => {
    expect(appointmentCount({ payload: [] })).toBe(0);
    expect(
      appointmentCount({ payload: { appointments: [{ status: "returned" }] } }),
    ).toBe(1);
    expect(appointmentCount({ payload: { status: "available" } })).toBeNull();
    expect(appointmentCount(null)).toBeNull();
    expect(hasReturnedContent({ payload: null })).toBe(false);
    expect(hasReturnedContent({ payload: {} })).toBe(false);
    expect(hasReturnedContent({ payload: { status: "unknown schema" } })).toBe(
      true,
    );
  });
});
