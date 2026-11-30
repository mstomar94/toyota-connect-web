import { ChevronDown, Clock3 } from "lucide-react";
import { sameReportTime } from "../../domain/time";
import { useVehicleReport } from "../vehicle-report";

/** Format native report dates consistently while retaining the full source timestamp in semantic markup. */
function reportTime(value: string) {
  return new Date(value).toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** The shared subheader retains freshness on every route without issuing another vehicle read. */
export function VehicleReportTime() {
  const report = useVehicleReport();
  const status = report?.statusReportedAt;
  const telemetry = report?.telemetryReportedAt;
  const primary = status || telemetry;
  const different = Boolean(
    status && telemetry && !sameReportTime(status, telemetry),
  );
  const missing = report?.loading
    ? "Reading report time…"
    : report?.failed
      ? "Report time unavailable"
      : report
        ? "Report time not provided"
        : "Report time not read";
  return (
    <details className="header-report-time" id="vehicle-report-time">
      <summary aria-label="Vehicle report time">
        <Clock3 size={14} aria-hidden="true" />
        <span>
          <small>
            {different
              ? "Vehicle status reported"
              : status
                ? "Vehicle reported"
                : telemetry
                  ? "Telemetry reported"
                  : "Vehicle report time"}
          </small>
          {primary ? (
            <time dateTime={primary}>{reportTime(primary)}</time>
          ) : (
            <span>{missing}</span>
          )}
        </span>
        {different && (
          <span className="report-time-difference">Sources differ</span>
        )}
        <ChevronDown size={12} aria-hidden="true" />
      </summary>
      <div className="header-report-detail">
        {different && status && telemetry ? (
          <dl>
            <div>
              <dt>Vehicle status</dt>
              <dd>
                <time dateTime={status}>{reportTime(status)}</time>
              </dd>
            </div>
            <div>
              <dt>Telemetry</dt>
              <dd>
                <time dateTime={telemetry}>{reportTime(telemetry)}</time>
              </dd>
            </div>
          </dl>
        ) : (
          <p>
            {status && telemetry
              ? "Vehicle status and telemetry share this report time."
              : status
                ? "Vehicle status report time. Telemetry time is not provided."
                : telemetry
                  ? "Telemetry report time. Vehicle status time is not provided."
                  : missing}
          </p>
        )}
      </div>
    </details>
  );
}
