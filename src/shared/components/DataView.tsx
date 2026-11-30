import { FileText } from "lucide-react";
import { record } from "../../domain/value";
import { responseRows } from "../../services/toyota/response";
import { fieldLabel } from "../format";
import { Empty } from "../ui";
import { StatusLine } from "./StatusLine";

/** Show live, variable schemas conservatively; authentication-like fields are always omitted. */
export function DataView({
  value,
  collapsed = false,
}: {
  value: unknown;
  collapsed?: boolean;
}) {
  const rows = responseRows(value);
  const empty =
    value === null ||
    value === undefined ||
    (Array.isArray(value) && !value.length) ||
    (typeof value === "object" &&
      !Array.isArray(value) &&
      !Object.keys(record(value)).length);
  if (empty) return <Empty icon={FileText} title="No data available" />;
  if (typeof value !== "object")
    return <p className="live-returned-text">{String(value)}</p>;
  const content = (
    <div className="returned-records">
      {rows.map((row, index) => (
        <div className="returned-record" key={index}>
          {Object.entries(row)
            .filter(
              ([key]) =>
                !/token|secret|password|authorization|cookie|authid/i.test(key),
            )
            .map(([key, field]) => (
              <ReturnedField
                key={key}
                label={fieldLabel(key)}
                value={field}
                depth={0}
              />
            ))}
        </div>
      ))}
    </div>
  );
  return collapsed ? (
    <details className="returned-details">
      <summary>Trip details</summary>
      {content}
    </details>
  ) : (
    content
  );
}

/** Bound recursion/array rendering and render all server strings as text, never HTML. */
function ReturnedField({
  label,
  value,
  depth,
}: {
  label: string;
  value: unknown;
  depth: number;
}) {
  if (value !== null && typeof value === "object") {
    if (depth >= 3)
      return (
        <StatusLine label={label} value="Additional nested data returned" />
      );
    const entries = Array.isArray(value)
      ? value
          .slice(0, 100)
          .map((field, index) => [String(index + 1), field] as const)
      : Object.entries(record(value)).filter(
          ([key]) =>
            !/token|secret|password|authorization|cookie|authid/i.test(key),
        );
    return (
      <details className="returned-details">
        <summary>
          {label}
          <span>
            {Array.isArray(value)
              ? `${value.length} items`
              : `${entries.length} fields`}
          </span>
        </summary>
        {entries.map(([key, field]) => (
          <ReturnedField
            key={key}
            label={fieldLabel(key)}
            value={field}
            depth={depth + 1}
          />
        ))}
        {Array.isArray(value) && value.length > 100 && (
          <p className="fine-print">Showing the first 100 items.</p>
        )}
      </details>
    );
  }
  const text =
    value === null || value === undefined || value === ""
      ? "Not provided"
      : typeof value === "boolean"
        ? value
          ? "Yes"
          : "No"
        : String(value);
  return (
    <StatusLine
      label={label}
      value={text.length > 1500 ? text.slice(0, 1500) + "…" : text}
    />
  );
}
