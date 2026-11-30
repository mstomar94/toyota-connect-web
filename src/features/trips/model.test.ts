import { describe, expect, it } from "vitest";
import { hasDrivingSummary, tripHistory } from "./model";

describe("native Trips navigation context", () => {
  it("recognizes returned driving data without treating zero or false as missing", () => {
    expect(hasDrivingSummary({ payload: { score: 0 } })).toBe(true);
    expect(hasDrivingSummary({ payload: { displayDriverScore: false } })).toBe(
      true,
    );
    expect(hasDrivingSummary({ cumulativeDistanceDriven: 0 })).toBe(true);
  });
  it("uses the null-context flow for absent or unrelated summary responses", () => {
    for (const value of [
      null,
      {},
      [],
      { payload: [] },
      { payload: null },
      { payload: {} },
      { payload: { message: "No summary" } },
    ])
      expect(hasDrivingSummary(value)).toBe(false);
  });
});

describe("native historical trip responses", () => {
  it("retains every returned record, including older dates and lists longer than 100 entries", () => {
    const trips = Array.from({ length: 120 }, (_, index) => ({
      tripId: `TEST-TRIP-${index}`,
      startDateTime:
        index === 0 ? "2020-01-01T00:00:00Z" : "2026-11-29T00:00:00Z",
    }));
    for (const value of [{ payload: trips }, { payload: { trips } }]) {
      const result = tripHistory(value);
      expect(result.problem).toBeNull();
      expect(result.trips).toEqual(trips);
      expect(result.trips[0]).toBe(trips[0]);
    }
  });
  it("keeps native v4 summary data when its list is empty or explicitly null", () => {
    for (const trips of [[], null])
      expect(
        tripHistory({
          payload: {
            trips,
            tripSummary: { distanceDriven: 30, drivingTimeInMinutes: 90 },
          },
        }),
      ).toEqual({
        trips: [],
        summary: { distanceKm: 30, hoursDriven: 1.5, averageSpeedKph: 20 },
        problem: null,
      });
  });
  it("preserves zero and missing quantities without dividing by rounded display hours", () => {
    const summary = (distanceDriven: unknown, drivingTimeInMinutes: unknown) =>
      tripHistory({
        payload: {
          trips: [],
          tripSummary: { distanceDriven, drivingTimeInMinutes },
        },
      }).summary;
    expect(summary(0, 0)).toEqual({
      distanceKm: 0,
      hoursDriven: 0,
      averageSpeedKph: 0,
    });
    expect(summary(1, 1)).toEqual({
      distanceKm: 1,
      hoursDriven: 0,
      averageSpeedKph: 60,
    });
    expect(summary(5, 0)?.averageSpeedKph).toBeNull();
    expect(summary("0", null)).toEqual({
      distanceKm: null,
      hoursDriven: null,
      averageSpeedKph: null,
    });
    expect(summary(-1, Infinity)).toEqual({
      distanceKm: null,
      hoursDriven: null,
      averageSpeedKph: null,
    });
    expect(
      summary(Number.MAX_VALUE, Number.MIN_VALUE)?.averageSpeedKph,
    ).toBeNull();
    expect(
      tripHistory({ payload: { trips: [], tripSummary: null } }).summary,
    ).toBeNull();
  });
  it("does not present missing or unfamiliar collections as a successful empty history", () => {
    for (const value of [
      null,
      {},
      { payload: null },
      { payload: { items: [] } },
      { payload: { trips: {} } },
      { payload: [null] },
    ])
      expect(tripHistory(value).problem).toBeTruthy();
    expect(tripHistory({ payload: [] }).problem).toBeNull();
  });
});
