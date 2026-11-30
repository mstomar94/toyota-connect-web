import { record } from "../../domain/value";

/** Responses use several envelope variants; preserve the payload exactly when present. */
export function payload(value: unknown): unknown {
  const item = record(value);
  return "payload" in item ? item.payload : value;
}

/** Display lists only where the returned schema actually contains a record array. */
export function responseRows(value: unknown): Record<string, unknown>[] {
  const data = payload(value);
  if (Array.isArray(data)) return data.map(record);
  const object = record(data);
  for (const key of [
    "trips",
    "notifications",
    "appointments",
    "serviceHistory",
    "items",
    "dataItems",
    "settings",
    "monthlyChargeDetails",
    "chargeHistory",
    "subscriptions",
    "availableSubscriptions",
  ])
    if (Array.isArray(object[key]))
      return (object[key] as unknown[]).map(record);
  return Object.keys(object).length ? [object] : [];
}

/** Null and empty responses are distinct from unfamiliar, nonempty appointment schemas. */
export function hasReturnedContent(value: unknown): boolean {
  const data = payload(value);
  return (
    data !== null &&
    data !== undefined &&
    (Array.isArray(data)
      ? data.length > 0
      : typeof data === "object"
        ? Object.keys(record(data)).length > 0
        : data !== "")
  );
}
