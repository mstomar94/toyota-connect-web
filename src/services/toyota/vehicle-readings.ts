import type {
  OverviewReading,
  OverviewSnapshot,
  VehicleReportTimes,
} from "../../domain/readings";
import { reportTimestamp } from "../../domain/time";
import { numberField, record, textField } from "../../domain/value";
import { payload } from "./response";

/** Extract each source's validated native timestamp without borrowing another source's report date. */
export function vehicleReportTimes(
  status: unknown,
  telemetry: unknown,
): VehicleReportTimes {
  return {
    statusReportedAt: reportTimestamp(record(payload(status)).occurrenceDate),
    telemetryReportedAt: reportTimestamp(
      record(payload(telemetry)).lastTimestamp,
    ),
  };
}

/** Each metric carries the timestamp of its own response; a successful fetch is not a fresh vehicle report. */
export function overviewSnapshot(
  status: unknown,
  telemetry: unknown,
  electric: boolean,
): OverviewSnapshot {
  const state = record(payload(status));
  const values = record(state.telemetry);
  const details = record(payload(telemetry));
  const { statusReportedAt: statusTime, telemetryReportedAt: telemetryTime } =
    vehicleReportTimes(status, telemetry);
  /** Prefer an actual numeric status reading, then the independent telemetry response; retain zero. */
  function reading(
    primary: unknown,
    fallback: unknown,
    unit: string,
  ): OverviewReading {
    if (numberField(primary) !== null)
      return {
        value: numberField(primary),
        unit: textField(record(primary).unit) || unit,
        source: "Vehicle status",
        reportedAt: statusTime,
      };
    if (numberField(fallback) !== null)
      return {
        value: numberField(fallback),
        unit: textField(record(fallback).unit) || unit,
        source: "Telemetry",
        reportedAt: telemetryTime,
      };
    return { value: null, unit, source: null, reportedAt: null };
  }
  return {
    energy: electric
      ? reading(null, record(details.evParameters).batteryPercentage, "%")
      : reading(values.fugage, details.fuelLevel, "%"),
    range: reading(values.rage, details.distanceToEmpty, "km"),
    odometer: reading(values.odo, details.odometer, "km"),
    statusReportedAt: statusTime,
  };
}
