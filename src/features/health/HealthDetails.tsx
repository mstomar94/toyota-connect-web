import type { LucideIcon } from "lucide-react";
import {
  Activity,
  CalendarDays,
  ChevronDown,
  ClipboardList,
  Clock3,
  FileText,
  MapPin,
  RefreshCw,
  Shield,
  Wrench,
} from "lucide-react";
import type { ReactNode } from "react";
import { record, textField } from "../../domain/value";
import { hasReturnedContent, payload } from "../../services/toyota/response";
import type { DetailReading } from "./details-model";
import { healthReportReadings, telemetryDetails } from "./details-model";
import { healthReportSummary } from "./model";

interface DetailProps {
  value: unknown;
  onRefresh: () => void;
  renderData: (value: unknown) => ReactNode;
}

/** Format validated source dates consistently in both detailed health views. */
function dateLabel(value: string, dateOnly = false): string {
  return new Date(value).toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
    ...(dateOnly ? {} : { hour: "2-digit", minute: "2-digit" }),
  });
}

/** A compact source toolbar makes refresh an explicit read and distinguishes the vehicle report time. */
function DetailSource({
  label,
  reportedAt,
  onRefresh,
}: {
  label: string;
  reportedAt: string | null;
  onRefresh: () => void;
}) {
  return (
    <div className="health-detail-source">
      <div>
        <span>{label}</span>
        <p>
          <Clock3 size={13} />
          {reportedAt ? (
            <time dateTime={reportedAt}>{dateLabel(reportedAt)}</time>
          ) : (
            "Report time not provided"
          )}
        </p>
      </div>
      <button className="health-detail-refresh" onClick={onRefresh}>
        <RefreshCw size={15} />
        <span>Refresh</span>
      </button>
    </div>
  );
}

/** Unit-bearing readings stay visible without requiring the user to open native field objects. */
function DetailReadings({ readings }: { readings: DetailReading[] }) {
  return (
    <div className="health-detail-readings">
      {readings.map((reading) => (
        <article aria-label={reading.label} key={reading.label}>
          <h3>{reading.label}</h3>
          <div>
            <strong>{reading.value ?? "—"}</strong>
            {reading.value !== null && reading.unit && (
              <span>{reading.unit}</span>
            )}
          </div>
          {reading.value === null && <p>Not provided</p>}
        </article>
      ))}
    </div>
  );
}

/** Unknown returned fields stay available on demand through the existing bounded, secret-filtering renderer. */
function SourceFields({
  value,
  renderData,
}: Pick<DetailProps, "value" | "renderData">) {
  return (
    <details className="health-detail-source-fields">
      <summary>
        <FileText size={16} />
        <span>All fields</span>
        <ChevronDown size={15} />
      </summary>
      <div>{renderData(value)}</div>
    </details>
  );
}

/** Dedicated telemetry view uses only the telemetry read, with no extra requests, fake values, or external map. */
export function TelemetryDetails({
  value,
  electric,
  onRefresh,
  renderData,
}: DetailProps & { electric: boolean }) {
  const summary = telemetryDetails(value, electric);
  return (
    <div className="health-detail-view telemetry-detail-view">
      <DetailSource
        label="Last reported"
        reportedAt={summary.reportedAt}
        onRefresh={onRefresh}
      />
      {hasReturnedContent(value) ? (
        <>
          <DetailReadings readings={summary.readings} />
          <section
            className="health-detail-section"
            aria-labelledby="telemetry-efficiency"
          >
            <div className="health-detail-section-title">
              <Activity size={18} />
              <h3 id="telemetry-efficiency">Overall efficiency</h3>
            </div>
            <p className="health-detail-efficiency">
              {summary.efficiency.value === null
                ? "Not available"
                : `${summary.efficiency.value} ${summary.efficiency.unit}`.trim()}
            </p>
          </section>
          {summary.preferences.length > 0 && (
            <section
              className="health-detail-section"
              aria-labelledby="telemetry-display"
            >
              <div className="health-detail-section-title">
                <ClipboardList size={18} />
                <h3 id="telemetry-display">Display preferences</h3>
              </div>
              <dl className="health-detail-definition">
                {summary.preferences.map((entry) => (
                  <div key={entry.label}>
                    <dt>{entry.label}</dt>
                    <dd>
                      {entry.value === null
                        ? "Not provided"
                        : entry.value
                          ? "Yes"
                          : "No"}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
          <details className="health-detail-location">
            <summary>
              <MapPin size={17} />
              <span>Last reported location</span>
              <ChevronDown size={15} />
            </summary>
            {summary.latitude !== null && summary.longitude !== null ? (
              <dl className="health-detail-definition">
                <div>
                  <dt>Latitude</dt>
                  <dd>{String(summary.latitude)}</dd>
                </div>
                <div>
                  <dt>Longitude</dt>
                  <dd>{String(summary.longitude)}</dd>
                </div>
              </dl>
            ) : (
              <p>Location unavailable.</p>
            )}
          </details>
          <SourceFields value={value} renderData={renderData} />
        </>
      ) : (
        <p className="health-detail-empty">Telemetry unavailable.</p>
      )}
    </div>
  );
}

/** Returned health collections are grouped without inventing severity, interpreting codes, or declaring all-clear. */
function ReportCollection({
  title,
  icon: Icon,
  value,
  renderData,
}: {
  title: string;
  icon: LucideIcon;
  value: unknown;
  renderData: DetailProps["renderData"];
}) {
  return (
    <section className="health-detail-section" aria-label={title}>
      <div className="health-detail-section-title">
        <Icon size={18} />
        <h3>{title}</h3>
        {Array.isArray(value) && <span>{value.length}</span>}
      </div>
      {value === null || value === undefined ? (
        <p className="health-detail-muted">Not available.</p>
      ) : Array.isArray(value) && value.length === 0 ? (
        <p className="health-detail-muted">No entries.</p>
      ) : (
        <div className="health-detail-collection">{renderData(value)}</div>
      )}
    </section>
  );
}

/** Full health report presents maintenance, report-specific readings and collections before optional source fields. */
export function FullHealthReportDetails({
  value,
  onRefresh,
  renderData,
}: DetailProps) {
  const summary = healthReportSummary(value);
  const report = record(payload(value));
  const metadata = record(report.metadata);
  const notes = [
    metadata.disclaimerNote,
    metadata.disclosure,
    metadata.thankYouNote,
  ]
    .map(textField)
    .filter((text): text is string => text !== null);
  return (
    <div className="health-detail-view full-health-detail-view">
      <DetailSource
        label="Vehicle recorded"
        reportedAt={summary.recordedAt}
        onRefresh={onRefresh}
      />
      {summary.hasContent ? (
        <>
          <section
            className="health-detail-maintenance"
            aria-labelledby="full-health-maintenance"
          >
            <div className="health-detail-section-title">
              <Wrench size={18} />
              <h3 id="full-health-maintenance">Maintenance & service</h3>
            </div>
            <dl className="health-detail-service-grid">
              <div>
                <dt>Last service</dt>
                <dd>
                  {summary.lastServiceDate ? (
                    <time dateTime={summary.lastServiceDate}>
                      {dateLabel(summary.lastServiceDate, true)}
                    </time>
                  ) : (
                    "Not provided"
                  )}
                </dd>
              </div>
              <div>
                <dt>Service odometer</dt>
                <dd>{summary.lastServiceOdometer || "Not provided"}</dd>
              </div>
              <div>
                <dt>Last service interval</dt>
                <dd>{summary.lastService || "Not provided"}</dd>
              </div>
              <div>
                <dt>Next service interval</dt>
                <dd>{summary.nextService || "Not provided"}</dd>
              </div>
            </dl>
          </section>
          <section
            className="health-detail-report-readings"
            aria-labelledby="full-health-readings"
          >
            <div className="health-detail-section-title">
              <Activity size={18} />
              <h3 id="full-health-readings">Report readings</h3>
            </div>
            <DetailReadings readings={healthReportReadings(value)} />
          </section>
          <ReportCollection
            title="Vehicle alerts"
            icon={Activity}
            value={report.currentVehicleAlerts}
            renderData={renderData}
          />
          <ReportCollection
            title="Service campaigns"
            icon={Shield}
            value={report.serviceCampaigns}
            renderData={renderData}
          />
          <ReportCollection
            title="Marketing campaigns"
            icon={ClipboardList}
            value={report.marketingCampaigns}
            renderData={renderData}
          />
          <section
            className="health-detail-section"
            aria-labelledby="full-health-information"
          >
            <div className="health-detail-section-title">
              <CalendarDays size={18} />
              <h3 id="full-health-information">Report information</h3>
            </div>
            <dl className="health-detail-definition">
              <div>
                <dt>Report created</dt>
                <dd>
                  {summary.createdAt ? (
                    <time dateTime={summary.createdAt}>
                      {dateLabel(summary.createdAt)}
                    </time>
                  ) : (
                    "Not provided"
                  )}
                </dd>
              </div>
              {textField(metadata.modelName) && (
                <div>
                  <dt>Vehicle model</dt>
                  <dd>{textField(metadata.modelName)}</dd>
                </div>
              )}
              {textField(metadata.colorDescription) && (
                <div>
                  <dt>Vehicle colour</dt>
                  <dd>{textField(metadata.colorDescription)}</dd>
                </div>
              )}
            </dl>
            {notes.length > 0 && (
              <details className="health-report-notes returned-details">
                <summary>Report notes</summary>
                {notes.map((text, index) => (
                  <p className="health-detail-report-note" key={index}>
                    {text}
                  </p>
                ))}
              </details>
            )}
          </section>
          <SourceFields value={value} renderData={renderData} />
        </>
      ) : (
        <p className="health-detail-empty">Health report unavailable.</p>
      )}
    </div>
  );
}
