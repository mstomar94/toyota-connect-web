import { HeartPulse } from "lucide-react";
import { record, textField } from "../../domain/value";
import { Empty } from "../ui";
import { StatusLine } from "./StatusLine";

/** Present every returned status section and preserve caution values rather than asserting all-secure. */
export function VehicleStatus({ data }: { data: Record<string, unknown> }) {
  const categories = Array.isArray(data.vehicleStatus)
    ? data.vehicleStatus
    : [];
  return categories.length ? (
    <div className="live-status-list">
      {categories.map((item, index) => {
        const category = record(item);
        const sections = Array.isArray(category.sections)
          ? category.sections
          : [];
        return (
          <div key={index}>
            <h3>{textField(category.category) || "Vehicle status"}</h3>
            {sections.map((entry, idx) => {
              const section = record(entry);
              if (section.isHidden === true) return null;
              const values = Array.isArray(section.values)
                ? section.values
                    .map((v) => textField(record(v).value))
                    .filter(Boolean)
                    .join(", ")
                : "Not provided";
              return (
                <StatusLine
                  key={idx}
                  label={textField(section.section) || "Status"}
                  value={values || "Not provided"}
                />
              );
            })}
          </div>
        );
      })}
    </div>
  ) : (
    <Empty icon={HeartPulse} title="Vehicle status unavailable" />
  );
}
