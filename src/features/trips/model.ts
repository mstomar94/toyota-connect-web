import { record } from "../../domain/value";
import { payload } from "../../services/toyota/response";

/** Native v4 summary values are kilometres and minutes; display calculations never determine which trips are retained. */
export interface TripSummary {
  distanceKm: number | null;
  hoursDriven: number | null;
  averageSpeedKph: number | null;
}

/** A missing or unfamiliar collection remains distinct from an explicit empty native trip list. */
export interface TripHistoryData {
  trips: Record<string, unknown>[];
  summary: TripSummary | null;
  problem: string | null;
}

/** Reject missing, nonnumeric, negative, and nonfinite quantities without converting them into zero. */
function quantity(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : null;
}

/** Adapt both native list variants without client date filters, slicing, sorting, or invented pagination. */
export function tripHistory(value: unknown): TripHistoryData {
  const data = payload(value);
  const object = record(data);
  const nativeSummary = record(object.tripSummary);
  const distanceKm = quantity(nativeSummary.distanceDriven);
  const minutes = quantity(nativeSummary.drivingTimeInMinutes);
  const summary =
    object.tripSummary !== null &&
    typeof object.tripSummary === "object" &&
    !Array.isArray(object.tripSummary)
      ? {
          distanceKm,
          hoursDriven: minutes === null ? null : Math.round(minutes / 6) / 10,
          averageSpeedKph:
            distanceKm === null || minutes === null
              ? null
              : minutes > 0
                ? quantity(Math.round((distanceKm / (minutes / 60)) * 10) / 10)
                : distanceKm === 0
                  ? 0
                  : null,
        }
      : null;
  const rows = Array.isArray(data) ? data : object.trips;
  if (
    Array.isArray(rows) &&
    rows.every(
      (row) => row !== null && typeof row === "object" && !Array.isArray(row),
    )
  )
    return { trips: rows.map(record), summary, problem: null };
  // The native v4 mapper treats an explicitly null list as empty, while retaining its summary.
  if (Object.hasOwn(object, "trips") && rows === null)
    return { trips: [], summary, problem: null };
  return {
    trips: [],
    summary,
    problem: "Toyota did not provide a recognized trip history response.",
  };
}

/** Recognize an actual native TkmDrivingItem, including zero/false values, before selecting its legacy trip flow. */
export function hasDrivingSummary(value: unknown): boolean {
  const summary = record(payload(value));
  return [
    "displayDriverScore",
    "score",
    "totalScore",
    "cumulativeDistanceDriven",
    "cumulativeTimeDriven",
    "averageSpeed",
    "days",
    "lastUpdatedTime",
    "harshAccelerationCount",
    "harshBrakingCount",
    "harshCorneringCount",
  ].some((key) => Object.hasOwn(summary, key));
}
