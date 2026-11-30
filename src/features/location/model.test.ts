import { describe, expect, it } from "vitest";
import { openStreetMapUrl, vehicleLocation } from "./model";

describe("native Find my car status adapter", () => {
  it("reads native coordinates and acquisition time independently from the status report time", () => {
    expect(
      vehicleLocation({
        payload: {
          latitude: "28.6129",
          longitude: "77.2295",
          address: "Test position",
          locationAcquisitionDatetime: "2026-11-28T05:30:00Z",
          occurrenceDate: "2026-11-29T00:00:00Z",
        },
      }),
    ).toEqual({
      position: { lat: 28.6129, lng: 77.2295 },
      address: "Test position",
      acquiredAt: "2026-11-28T05:30:00Z",
      statusReportedAt: "2026-11-29T00:00:00Z",
    });
  });
  it("preserves an explicit zero position but never invents one for missing or malformed fields", () => {
    expect(
      vehicleLocation({ payload: { latitude: 0, longitude: "0" } }).position,
    ).toEqual({ lat: 0, lng: 0 });
    for (const value of [
      null,
      {},
      { payload: null },
      { payload: { latitude: false, longitude: 0 } },
      { payload: { latitude: " ", longitude: "" } },
      { payload: { latitude: 91, longitude: 181 } },
    ])
      expect(vehicleLocation(value).position).toBeNull();
  });
  it("does not use request timestamps or another source's time as the position acquisition time", () => {
    expect(
      vehicleLocation({
        payload: {
          latitude: 0,
          longitude: 0,
          occurrenceDate: "2026-11-29T00:00:00Z",
          locationAcquisitionDatetime: "invalid",
        },
      }).acquiredAt,
    ).toBeNull();
  });
  it("creates an explicit OpenStreetMap navigation target with the exact native point", () => {
    const url = new URL(openStreetMapUrl({ lat: -12.25, lng: 0 }));
    expect(url.origin).toBe("https://www.openstreetmap.org");
    expect(url.searchParams.get("mlat")).toBe("-12.25");
    expect(url.searchParams.get("mlon")).toBe("0");
    expect(url.hash).toBe("#map=16/-12.25/0");
  });
});
