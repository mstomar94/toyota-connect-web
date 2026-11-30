import { numberField, record, textField } from "../domain/value";

/** Page labels use product language while operation IDs and gateway contracts remain unchanged. */
const OPERATION_LABELS: Readonly<Record<string, string>> = {
  "health-report": "Health report",
  manual: "Owner’s manual",
  telemetry: "Telemetry",
  "rsa-problems": "Assistance categories",
  "rsa-cases": "Assistance history",
  "estimate-cities": "Service cities",
  "estimate-fuel-types": "Fuel types",
  "service-expenses": "Service expenses",
  "body-expenses": "Body repairs",
  finance: "Finance",
  "insurance-products": "Insurance options",
  marketing: "Offers",
  contacts: "Contact Toyota",
  "guest-profile": "Guest drivers",
  "climate-schedules": "Climate schedules",
  trips: "Trips",
  "ev-trips": "Trips",
  "engine-status": "Engine status",
};

/** Native parameter names stay on the wire; form labels explain the requested input. */
const PARAMETER_LABELS: Readonly<Record<string, string>> = {
  tripId: "Trip ID",
  dealerCd: "Dealer code",
  roNumber: "RO number",
  YEAR: "Year",
  userLatitude: "Latitude",
  userLongitude: "Longitude",
  brandId: "Brand ID",
  query: "Search",
  policyNumber: "Policy number",
  katashikiCode: "Model code",
  suffixCode: "Suffix code",
  modelyear: "Model year",
};

/** Prefer concise product labels with the catalog label as a forward-compatible fallback. */
export function operationLabel(id: string, fallback: string): string {
  return Object.hasOwn(OPERATION_LABELS, id) ? OPERATION_LABELS[id] : fallback;
}

/** Humanize form inputs without renaming request fields or changing validation. */
export function parameterLabel(name: string): string {
  return Object.hasOwn(PARAMETER_LABELS, name)
    ? PARAMETER_LABELS[name]
    : fieldLabel(name);
}

/** Humanize actual returned field names without changing their meaning or introducing inferred values. */
export function fieldLabel(key: string): string {
  return key
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[-_]/g, " ")
    .replace(/^./, (text) => text.toUpperCase());
}

/** Format absent telemetry as unavailable and keep its backend-reported units. */
export function telemetryText(value: unknown, fallbackUnit = ""): string {
  const number = numberField(value);
  if (number === null) return "—";
  const unit = textField(record(value).unit) || fallbackUnit;
  return `${number.toLocaleString("en-IN")} ${unit}`.trim();
}
