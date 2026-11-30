import { reportTimestamp } from "../../domain/time";
import { numberField, record, textField } from "../../domain/value";
import { payload } from "../../services/toyota/response";

export interface DetailReading {
  label: string;
  value: string | null;
  unit: string;
}

/** Preserve numeric zero and native units; unknown objects and absent values never become readings. */
function telemetryReading(
  label: string,
  value: unknown,
  fallbackUnit = "",
): DetailReading {
  const number = numberField(value);
  return {
    label,
    value: number === null ? null : number.toLocaleString("en-IN"),
    unit: textField(record(value).unit) || fallbackUnit,
  };
}

/** Native report values can be strings; keep their text rather than calculating or coercing service/vehicle data. */
function reportReading(label: string, value: unknown): DetailReading {
  const raw =
    value !== null && typeof value === "object" ? record(value).value : value;
  const text =
    typeof raw === "number" && Number.isFinite(raw)
      ? raw.toLocaleString("en-IN")
      : textField(raw);
  return { label, value: text, unit: textField(record(value).unit) || "" };
}

/** Accept finite coordinate numbers or nonempty numeric strings, including zero, within geographic bounds. */
function coordinate(value: unknown, maximum: number): number | null {
  if (typeof value !== "number" && (typeof value !== "string" || !value.trim()))
    return null;
  const number = Number(value);
  return Number.isFinite(number) && Math.abs(number) <= maximum ? number : null;
}

/** This popup uses telemetry alone, never the status endpoint or its different report timestamp. */
export function telemetryDetails(value: unknown, electric: boolean) {
  const data = record(payload(value));
  const location = record(data.vehicleLocation);
  return {
    reportedAt: reportTimestamp(data.lastTimestamp),
    readings: [
      telemetryReading("Odometer", data.odometer),
      electric
        ? telemetryReading(
            "Battery level",
            record(data.evParameters).batteryPercentage,
            "%",
          )
        : telemetryReading("Fuel level", data.fuelLevel, "%"),
      telemetryReading("Range", data.distanceToEmpty),
    ],
    efficiency: telemetryReading("Overall efficiency", data.overallEfficiency),
    latitude: coordinate(location.latitude, 90),
    longitude: coordinate(location.longitude, 180),
    preferences: [
      {
        label: "Show range",
        value:
          typeof data.displayDistanceToEmpty === "boolean"
            ? data.displayDistanceToEmpty
            : null,
        provided: "displayDistanceToEmpty" in data,
      },
      {
        label: "Show service reminder",
        value:
          typeof data.displayNextService === "boolean"
            ? data.displayNextService
            : null,
        provided: "displayNextService" in data,
      },
    ].filter((entry) => entry.provided),
  };
}

/** The health report has a separate snapshot and may report numbers as unit-bearing strings. */
export function healthReportReadings(value: unknown): DetailReading[] {
  const status = record(record(payload(value)).vehicleStatus);
  return [
    reportReading("Fuel level", status.fuelLevel),
    reportReading("Distance driven", status.distanceDriven),
    reportReading("Range", status.distanceToEmpty),
  ];
}
