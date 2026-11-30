import { describe, expect, it } from "vitest";
import {
  healthReportSummary,
  healthWarningCount,
  returnedCount,
} from "./model";

describe("Vehicle Health presentation", () => {
  it("preserves native service intervals and keeps vehicle, service and report dates separate", () => {
    const result = healthReportSummary({
      payload: {
        maintenanceStatus: {
          lastServiceDate: "2026-09-01T06:00:00Z",
          lastServiceOdometer: "0 KM",
          lastPMServiceDone: "5000 KM",
          nextPMService: "10000 KM/12 Months",
        },
        currentVehicleAlerts: [],
        serviceCampaigns: [{ description: "Returned campaign" }],
        vehicleStatus: { recordedDateTime: "2026-11-25T08:00:00Z" },
        metadata: { createdAt: "2026-11-27T09:00:00Z" },
      },
    });
    expect(result.lastServiceOdometer).toBe("0 KM");
    expect(result.nextService).toBe("10000 KM/12 Months");
    expect(result.alertCount).toBe(0);
    expect(result.campaignCount).toBe(1);
    expect(result.lastServiceDate).toBe("2026-09-01T06:00:00Z");
    expect(result.recordedAt).toBe("2026-11-25T08:00:00Z");
    expect(result.createdAt).toBe("2026-11-27T09:00:00Z");
  });
  it("does not turn absent or malformed report fields into zero, a due date or an all-clear state", () => {
    const result = healthReportSummary({
      payload: {
        maintenanceStatus: { nextPMService: { value: 10000 } },
        currentVehicleAlerts: null,
        serviceCampaigns: {},
        vehicleStatus: { recordedDateTime: "invalid" },
        metadata: { createdAt: "2026-11-27T09:00:00" },
      },
    });
    expect(result.alertCount).toBeNull();
    expect(result.campaignCount).toBeNull();
    expect(result.nextService).toBeNull();
    expect(result.lastServiceDate).toBeNull();
    expect(result.recordedAt).toBeNull();
    expect(result.createdAt).toBeNull();
  });
  it("distinguishes empty reports from unfamiliar nonempty schemas", () => {
    expect(healthReportSummary({ payload: null }).hasContent).toBe(false);
    expect(healthReportSummary({ payload: [] }).hasContent).toBe(false);
    expect(healthReportSummary({ payload: {} }).hasContent).toBe(false);
    expect(
      healthReportSummary({ payload: { unfamiliar: true } }).hasContent,
    ).toBe(true);
  });
  it("counts only explicit warning collections without treating the VIN or envelope as a warning", () => {
    expect(
      healthWarningCount({ payload: { warning: [], vin: "TESTVIN" } }),
    ).toBe(0);
    expect(
      healthWarningCount({
        payload: { warning: [{ description: "Returned warning" }] },
      }),
    ).toBe(1);
    expect(healthWarningCount({ payload: { warning: null } })).toBeNull();
    expect(healthWarningCount({ payload: { warnings: [] } })).toBeNull();
  });
  it("never counts an arbitrary object or numeric value as a returned list", () => {
    expect(returnedCount([])).toBe(0);
    expect(returnedCount([{}, {}])).toBe(2);
    expect(returnedCount({ count: 0 })).toBeNull();
    expect(returnedCount(0)).toBeNull();
    expect(returnedCount(null)).toBeNull();
  });
});
