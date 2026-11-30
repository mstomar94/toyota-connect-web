/** Narrow untrusted JSON without weakening the types of consumers. */
export function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/** Optional backend text is never converted to a misleading empty numeric value. */
export function textField(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

/** Finite telemetry values retain their units and missing-data distinction. */
export function numberField(value: unknown): number | null {
  const field = typeof value === "object" ? record(value).value : value;
  return typeof field === "number" && Number.isFinite(field) ? field : null;
}
