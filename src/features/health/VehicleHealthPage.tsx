import type { LucideIcon } from "lucide-react";
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  BatteryCharging,
  CalendarDays,
  CircleAlert,
  ClipboardList,
  FileText,
  Fuel,
  Gauge,
  Info,
  LockKeyhole,
  RefreshCw,
  Route,
  Shield,
  Wrench,
} from "lucide-react";
import type { KeyboardEvent, ReactNode } from "react";
import { useId, useState } from "react";
import { canReadAutomatically } from "../../domain/capabilities";
import type { OverviewReading } from "../../domain/readings";
import { sameReportTime } from "../../domain/time";
import { record } from "../../domain/value";
import type { LiveVehicle } from "../../domain/vehicle";
import type { OperationInfo } from "../../services/toyota/contracts";
import { hasReturnedContent, payload } from "../../services/toyota/response";
import {
  overviewSnapshot,
  vehicleReportTimes,
} from "../../services/toyota/vehicle-readings";
import type { ResourceState } from "../../shared/types";
import { Dialog } from "../../shared/ui";
import { useResource } from "../../shared/use-resource";
import { usePublishVehicleReport } from "../../shared/vehicle-report";
import { FullHealthReportDetails, TelemetryDetails } from "./HealthDetails";
import {
  healthReportSummary,
  healthWarningCount,
  returnedCount,
} from "./model";

/** Report sections select only the existing allowlisted health reads. */
const HEALTH_TABS = [
  { id: "health-report", label: "Health report", icon: ClipboardList },
  { id: "health-status", label: "Health status", icon: Activity },
  { id: "recalls", label: "Campaigns & recalls", icon: Shield },
] as const;
type HealthTab = (typeof HEALTH_TABS)[number]["id"];
type HealthResource = ResourceState & { reload: () => void };
type Detail = "telemetry" | HealthTab;

/** Format only validated native report dates, keeping HTTP retrieval times out of vehicle readings. */
function formatReportTime(value: string): string {
  return new Date(value).toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Read-only health workspace reuses scoped requests and conservative Overview reading provenance. */
export default function VehicleHealthPage({
  vehicle,
  catalog,
  renderStatus,
  renderData,
}: {
  vehicle: LiveVehicle;
  catalog: OperationInfo[];
  renderStatus: (data: Record<string, unknown>) => ReactNode;
  renderData: (data: unknown) => ReactNode;
}) {
  const [tab, setTab] = useState<HealthTab>("health-report");
  const [detail, setDetail] = useState<Detail | null>(null);
  const tabPrefix = useId();
  /** Dashboard consumers accept parameter-free reads only, even if a future catalog changes. */
  const canRead = (id: string) =>
    canReadAutomatically(
      catalog.find((entry) => entry.id === id),
      true,
    );
  const status = useResource(
    "vehicle-status",
    vehicle.vin,
    canRead("vehicle-status"),
  );
  const telemetry = useResource("telemetry", vehicle.vin, canRead("telemetry"));
  const report = useResource(
    "health-report",
    vehicle.vin,
    canRead("health-report"),
  );
  const extra = useResource(
    tab,
    vehicle.vin,
    tab !== "health-report" && canRead(tab),
  );
  const active = tab === "health-report" ? report : extra;
  const snapshot = overviewSnapshot(
    status.status === "ready" ? status.data : null,
    telemetry.status === "ready" ? telemetry.data : null,
    vehicle.electric,
  );
  const reportTimes = vehicleReportTimes(
    status.status === "ready" ? status.data : null,
    telemetry.status === "ready" ? telemetry.data : null,
  );
  usePublishVehicleReport(
    vehicle.vin,
    reportTimes,
    status.status === "loading" || telemetry.status === "loading",
    status.status === "error" || telemetry.status === "error",
  );
  const care = healthReportSummary(
    report.status === "ready" ? report.data : null,
  );
  const headerTime =
    reportTimes.statusReportedAt || reportTimes.telemetryReportedAt;
  const recordedAt = sameReportTime(care.recordedAt, headerTime)
    ? null
    : care.recordedAt;
  const createdAt = sameReportTime(care.createdAt, headerTime)
    ? null
    : care.createdAt;
  const warningCount =
    active.status === "ready" ? healthWarningCount(active.data) : null;
  const recallCount =
    active.status === "ready" ? returnedCount(payload(active.data)) : null;
  const busy = [
    status,
    telemetry,
    report,
    ...(tab === "health-report" ? [] : [extra]),
  ].some((read) => read.status === "loading");
  const detailResource =
    detail === "telemetry"
      ? telemetry
      : detail === "health-report"
        ? report
        : extra;
  const detailTitle =
    detail === "telemetry"
      ? "Telemetry details"
      : HEALTH_TABS.find((entry) => entry.id === detail)?.label ||
        "Health details";

  /** Refresh stored read responses; this never requests a diagnostic scan or remote action. */
  function refreshHealth() {
    status.reload();
    telemetry.reload();
    report.reload();
    if (tab !== "health-report") extra.reload();
  }

  /** Automatic tabs keep keyboard focus and selected content synchronized. */
  function onTabKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const next =
      event.key === "ArrowRight"
        ? (index + 1) % HEALTH_TABS.length
        : event.key === "ArrowLeft"
          ? (index + HEALTH_TABS.length - 1) % HEALTH_TABS.length
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? HEALTH_TABS.length - 1
              : null;
    if (next === null) return;
    event.preventDefault();
    setTab(HEALTH_TABS[next].id);
    document.getElementById(`${tabPrefix}-${HEALTH_TABS[next].id}`)?.focus();
  }

  return (
    <div className="health-page">
      <section
        aria-labelledby="health-readings-title"
        className="health-readings"
      >
        <div className="health-section-heading">
          <div>
            <h2 id="health-readings-title">Vehicle readings</h2>
          </div>
          <button
            className="health-refresh"
            onClick={refreshHealth}
            disabled={
              busy ||
              !["vehicle-status", "telemetry", "health-report", tab].some(
                canRead,
              )
            }
            aria-label="Refresh Vehicle Health"
          >
            <RefreshCw size={15} />
            <span>Refresh</span>
          </button>
        </div>
        <div className="health-reading-grid">
          <HealthReading
            label="Odometer"
            icon={Gauge}
            reading={snapshot.odometer}
            loading={
              status.status === "loading" || telemetry.status === "loading"
            }
          />
          <HealthReading
            label={vehicle.electric ? "Battery level" : "Fuel level"}
            icon={vehicle.electric ? BatteryCharging : Fuel}
            reading={snapshot.energy}
            loading={
              vehicle.electric
                ? telemetry.status === "loading"
                : status.status === "loading" || telemetry.status === "loading"
            }
          />
          <HealthReading
            label="Range"
            icon={Route}
            reading={snapshot.range}
            loading={
              status.status === "loading" || telemetry.status === "loading"
            }
          />
        </div>
        <ReadState resource={telemetry} label="telemetry" hideLoading />
        <div className="health-reading-foot">
          {canRead("telemetry") && (
            <button onClick={() => setDetail("telemetry")}>
              Telemetry details
              <ArrowUpRight size={14} />
            </button>
          )}
        </div>
      </section>

      <div className="health-workspace">
        <section
          className="health-status-card"
          aria-labelledby="health-status-title"
        >
          <div className="health-card-heading">
            <div>
              <h2 id="health-status-title">Vehicle status</h2>
            </div>
            <button
              className="health-icon-button"
              aria-label="Refresh vehicle status"
              disabled={
                status.status === "loading" || !canRead("vehicle-status")
              }
              onClick={status.reload}
            >
              <RefreshCw size={16} />
            </button>
          </div>
          <div className="health-status-content">
            <ReadState resource={status} label="vehicle status" />
            {status.status === "ready" &&
              renderStatus(record(payload(status.data)))}
          </div>
        </section>

        <section
          className="health-reports"
          aria-labelledby="health-reports-title"
        >
          <div className="health-section-heading health-report-heading">
            <div>
              <h2 id="health-reports-title">Maintenance & alerts</h2>
            </div>
            <FileText size={21} />
          </div>
          <div
            className="health-tabs"
            role="tablist"
            aria-label="Health information"
          >
            {HEALTH_TABS.map(({ id, label, icon: Icon }, index) => (
              <button
                key={id}
                role="tab"
                id={`${tabPrefix}-${id}`}
                aria-controls={`${tabPrefix}-panel`}
                aria-selected={tab === id}
                tabIndex={tab === id ? 0 : -1}
                onKeyDown={(event) => onTabKey(event, index)}
                onClick={() => setTab(id)}
              >
                <Icon size={15} />
                <span>{label}</span>
              </button>
            ))}
          </div>
          <section
            className="health-report-panel"
            role="tabpanel"
            id={`${tabPrefix}-panel`}
            aria-labelledby={`${tabPrefix}-${tab}`}
            tabIndex={0}
          >
            <div className="health-panel-topline">
              <button
                className="health-icon-button"
                aria-label={`Refresh ${HEALTH_TABS.find((entry) => entry.id === tab)?.label}`}
                disabled={active.status === "loading" || !canRead(tab)}
                onClick={active.reload}
              >
                <RefreshCw size={15} />
              </button>
            </div>
            <ReadState
              resource={active}
              label={
                tab === "health-report"
                  ? "health report"
                  : tab === "health-status"
                    ? "health status"
                    : "campaigns and recalls"
              }
            />
            {active.status === "ready" &&
              tab === "health-report" &&
              (care.hasContent ? (
                <>
                  <div className="health-maintenance">
                    <div className="health-maintenance-heading">
                      <span>
                        <Wrench size={19} />
                      </span>
                      <div>
                        <h3>Service summary</h3>
                      </div>
                    </div>
                    <dl className="health-service-dates">
                      <div>
                        <dt>
                          <CalendarDays size={14} />
                          Last service
                        </dt>
                        <dd>
                          {care.lastServiceDate ? (
                            <time dateTime={care.lastServiceDate}>
                              {new Date(
                                care.lastServiceDate,
                              ).toLocaleDateString(undefined, {
                                day: "numeric",
                                month: "short",
                                year: "numeric",
                              })}
                            </time>
                          ) : (
                            "Not provided"
                          )}
                        </dd>
                        <small>
                          {care.lastServiceOdometer ||
                            "Service odometer not provided"}
                        </small>
                      </div>
                      <div>
                        <dt>
                          <Wrench size={14} />
                          Last service interval
                        </dt>
                        <dd>{care.lastService || "Not provided"}</dd>
                      </div>
                    </dl>
                    <div className="health-next-service">
                      <span className="health-next-icon">
                        <CalendarDays size={20} />
                      </span>
                      <div>
                        <span>NEXT SERVICE INTERVAL</span>
                        <strong>{care.nextService || "Not provided"}</strong>
                      </div>
                    </div>
                  </div>
                  <div className="health-report-counts">
                    <ReportCount
                      label="Alerts"
                      count={care.alertCount}
                      icon={CircleAlert}
                    />
                    <ReportCount
                      label="Service campaigns"
                      count={care.campaignCount}
                      icon={ClipboardList}
                    />
                  </div>
                  {(recordedAt || createdAt) && (
                    <div className="health-report-times">
                      {recordedAt && (
                        <span>
                          Vehicle recorded{" "}
                          <time dateTime={recordedAt}>
                            {formatReportTime(recordedAt)}
                          </time>
                        </span>
                      )}
                      {createdAt && (
                        <span>
                          Report created{" "}
                          <time dateTime={createdAt}>
                            {formatReportTime(createdAt)}
                          </time>
                        </span>
                      )}
                    </div>
                  )}
                </>
              ) : (
                <HealthEmpty
                  icon={ClipboardList}
                  title="Health report unavailable"
                />
              ))}
            {active.status === "ready" && tab === "health-status" && (
              <HealthEmpty
                icon={Activity}
                title={
                  warningCount === null
                    ? hasReturnedContent(active.data)
                      ? "Health status available"
                      : "Health status unavailable"
                    : `${warningCount} ${warningCount === 1 ? "warning" : "warnings"}`
                }
              />
            )}
            {active.status === "ready" && tab === "recalls" && (
              <HealthEmpty
                icon={Shield}
                title={
                  recallCount === null
                    ? hasReturnedContent(active.data)
                      ? "Campaign details"
                      : "Campaign information unavailable"
                    : `${recallCount} ${recallCount === 1 ? "campaign" : "campaigns"}`
                }
              />
            )}
            {canRead(tab) && (
              <button
                className="health-details-button"
                onClick={() => setDetail(tab)}
              >
                {tab === "health-report"
                  ? "View full health report"
                  : tab === "health-status"
                    ? "View health status details"
                    : "View campaign & recall details"}
                <ArrowRight size={16} />
              </button>
            )}
          </section>
        </section>
      </div>

      {detail && (
        <Dialog
          title={detailTitle}
          onClose={() => setDetail(null)}
          className={
            detail === "telemetry" || detail === "health-report"
              ? "health-detail-dialog"
              : undefined
          }
        >
          {detail !== "telemetry" && detail !== "health-report" && (
            <div className="health-dialog-top">
              <button
                className="health-refresh"
                disabled={detailResource.status === "loading"}
                onClick={detailResource.reload}
              >
                <RefreshCw size={14} />
                Refresh
              </button>
            </div>
          )}
          <ReadState
            resource={detailResource}
            label={detailTitle.toLowerCase()}
          />
          {detailResource.status === "ready" &&
            (detail === "telemetry" ? (
              <TelemetryDetails
                value={detailResource.data}
                electric={vehicle.electric}
                onRefresh={detailResource.reload}
                renderData={renderData}
              />
            ) : detail === "health-report" ? (
              <FullHealthReportDetails
                value={detailResource.data}
                onRefresh={detailResource.reload}
                renderData={renderData}
              />
            ) : (
              renderData(detailResource.data)
            ))}
        </Dialog>
      )}
    </div>
  );
}

/** Keep pending placeholders in the value slot; reserve the caption for a confirmed missing reading. */
function HealthReading({
  label,
  icon: Icon,
  reading,
  loading,
}: {
  label: string;
  icon: LucideIcon;
  reading: OverviewReading;
  loading: boolean;
}) {
  return (
    <article
      className="health-reading"
      aria-label={label}
      aria-busy={loading && reading.value === null}
    >
      <div className="health-reading-label">
        <span>
          <Icon size={18} />
        </span>
        <h3>{label}</h3>
      </div>
      <div className="health-reading-value">
        <strong>
          {loading && reading.value === null ? (
            <span className="reading-placeholder" role="status">
              <span className="sr-only">Loading {label.toLowerCase()}…</span>
            </span>
          ) : reading.value === null ? (
            "—"
          ) : (
            reading.value.toLocaleString("en-IN")
          )}
        </strong>
        {reading.value !== null && <span>{reading.unit}</span>}
      </div>
      {reading.value === null && !loading && <p>Not available</p>}
    </article>
  );
}

/** Counts describe explicit returned collections and never imply an all-clear health assessment. */
function ReportCount({
  label,
  count,
  icon: Icon,
}: {
  label: string;
  count: number | null;
  icon: LucideIcon;
}) {
  return (
    <div className="health-report-count">
      <span>
        <Icon size={17} />
        {label}
      </span>
      <strong>{count === null ? "—" : count}</strong>
      {count === null && <small>Not available</small>}
    </div>
  );
}

/** Endpoint failures remain independent and retryable without hiding other successful reads. */
function ReadState({
  resource,
  label,
  hideLoading = false,
}: {
  resource: HealthResource;
  label: string;
  hideLoading?: boolean;
}) {
  if (
    resource.status === "ready" ||
    (hideLoading && resource.status === "loading")
  )
    return null;
  if (resource.status === "loading")
    return (
      <div className="health-loading" role="status">
        <RefreshCw size={17} />
        Loading {label}…
      </div>
    );
  if (resource.status === "unavailable")
    return <HealthEmpty icon={LockKeyhole} title="Information unavailable" />;
  return (
    <div className="health-read-error" role="alert">
      <Info size={18} />
      <div>
        <strong>We couldn’t load {label}.</strong>
        <p>{resource.error}</p>
      </div>
      <button aria-label={`Retry ${label}`} onClick={resource.reload}>
        <RefreshCw size={15} />
        Retry
      </button>
    </div>
  );
}

/** Neutral empty states keep absent and unsupported health data distinct from a positive result. */
function HealthEmpty({
  icon: Icon,
  title,
  text,
}: {
  icon: LucideIcon;
  title: string;
  text?: string;
}) {
  return (
    <div className="health-empty">
      <span>
        <Icon size={26} />
      </span>
      <h3>{title}</h3>
      {text && <p>{text}</p>}
    </div>
  );
}
