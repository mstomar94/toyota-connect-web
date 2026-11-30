import { describe, expect, it } from "vitest";
import { sameReportTime } from "../../domain/time";
import { vehicleReportTimes } from "./vehicle-readings";

describe("header report provenance", () => {
  it("recognizes the same report instant across offsets without conflating missing dates", () => {
    expect(
      sameReportTime("2026-11-27T06:52:48Z", "2026-11-27T12:22:48+05:30"),
    ).toBe(true);
    expect(sameReportTime("2026-11-27T06:52:48Z", "2026-11-27T06:53:48Z")).toBe(
      false,
    );
    expect(sameReportTime(null, null)).toBe(false);
    expect(sameReportTime("invalid", "invalid")).toBe(false);
  });
  it("retains independent native dates even when the two reports differ", () => {
    expect(
      vehicleReportTimes(
        { payload: { occurrenceDate: "2026-11-27T06:52:48Z" } },
        { payload: { lastTimestamp: "2026-11-26T08:00:00Z" } },
      ),
    ).toEqual({
      statusReportedAt: "2026-11-27T06:52:48Z",
      telemetryReportedAt: "2026-11-26T08:00:00Z",
    });
  });
  it("does not fill a missing status date with telemetry or HTTP retrieval time", () => {
    expect(
      vehicleReportTimes(
        { fetchedAt: Date.now() },
        { payload: { lastTimestamp: "2026-11-26T08:00:00Z" } },
      ),
    ).toEqual({
      statusReportedAt: null,
      telemetryReportedAt: "2026-11-26T08:00:00Z",
    });
  });
  it("rejects ambiguous dates and clears both dates for missing responses", () => {
    expect(
      vehicleReportTimes(
        { occurrenceDate: "2026-11-27T06:52:48" },
        { lastTimestamp: "invalid" },
      ),
    ).toEqual({ statusReportedAt: null, telemetryReportedAt: null });
    expect(vehicleReportTimes(null, null)).toEqual({
      statusReportedAt: null,
      telemetryReportedAt: null,
    });
  });
});
