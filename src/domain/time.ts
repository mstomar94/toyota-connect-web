import { textField } from "./value";

/** Reject invalid or timezone-ambiguous timestamps rather than displaying a guessed report time. */
export function reportTimestamp(value: unknown): string | null {
  const text = textField(value);
  return text &&
    /^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:?\d{2})$/i.test(text) &&
    Number.isFinite(Date.parse(text))
    ? text
    : null;
}

/** Compare native report instants across timezone spellings; missing or invalid dates never establish equality. */
export function sameReportTime(
  left: string | null | undefined,
  right: string | null | undefined,
): boolean {
  if (!left || !right) return false;
  const time = Date.parse(left);
  return Number.isFinite(time) && time === Date.parse(right);
}
