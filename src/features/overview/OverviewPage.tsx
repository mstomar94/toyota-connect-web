import type { LucideIcon } from "lucide-react";
import {
  ArrowRight,
  ArrowUpRight,
  BatteryCharging,
  Building2,
  CalendarDays,
  CarFront,
  Fuel,
  Gauge,
  HeartPulse,
  Info,
  MapPin,
  Phone,
  RefreshCw,
  Route,
  ShieldCheck,
  Smartphone,
  Wrench,
} from "lucide-react";
import type { ReactNode } from "react";
import { useState } from "react";
import { canReadAutomatically } from "../../domain/capabilities";
import type { OverviewReading } from "../../domain/readings";
import { record } from "../../domain/value";
import type { LiveVehicle } from "../../domain/vehicle";
import type { OperationInfo } from "../../services/toyota/contracts";
import { hasReturnedContent, payload } from "../../services/toyota/response";
import {
  overviewSnapshot,
  vehicleReportTimes,
} from "../../services/toyota/vehicle-readings";
import type { Page, ResourceState } from "../../shared/types";
import { Dialog } from "../../shared/ui";
import { useResource } from "../../shared/use-resource";
import { usePublishVehicleReport } from "../../shared/vehicle-report";
import { appointmentCount, dealerSummary } from "./model";

/** These shortcuts navigate to existing read-only routes and never dispatch a vehicle command. */
const SHORTCUTS: {
  page: Page;
  label: string;
  icon: LucideIcon;
}[] = [
  {
    page: "remote",
    label: "Remote controls",
    icon: Smartphone,
  },
  {
    page: "health",
    label: "Vehicle health",
    icon: HeartPulse,
  },
  {
    page: "location",
    label: "Find my car",
    icon: MapPin,
  },
  {
    page: "trips",
    label: "Trip insights",
    icon: Route,
  },
  {
    page: "safety",
    label: "Safety & security",
    icon: ShieldCheck,
  },
  {
    page: "service",
    label: "Service & care",
    icon: Wrench,
  },
];
type OverviewResource = ResourceState & { reload: () => void };

/** Live dashboard owns one cancellable consumer per read and leaves all business writes unavailable. */
export default function OverviewPage({
  vehicle,
  catalog,
  onNavigate,
  renderVehicle,
  renderStatus,
  renderData,
}: {
  vehicle: LiveVehicle;
  catalog: OperationInfo[];
  onNavigate: (page: Page) => void;
  renderVehicle: (vehicle: LiveVehicle) => ReactNode;
  renderStatus: (data: Record<string, unknown>) => ReactNode;
  renderData: (value: unknown) => ReactNode;
}) {
  const [detail, setDetail] = useState<"dealer" | "appointments" | null>(null);
  /** Only catalogued parameter-free reads may execute from the dashboard. */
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
  const dealer = useResource(
    "preferred-dealer",
    vehicle.vin,
    canRead("preferred-dealer"),
  );
  const appointments = useResource(
    "appointments",
    vehicle.vin,
    canRead("appointments"),
  );
  const snapshot = overviewSnapshot(
    status.status === "ready" ? status.data : null,
    telemetry.status === "ready" ? telemetry.data : null,
    vehicle.electric,
  );
  usePublishVehicleReport(
    vehicle.vin,
    vehicleReportTimes(
      status.status === "ready" ? status.data : null,
      telemetry.status === "ready" ? telemetry.data : null,
    ),
    status.status === "loading" || telemetry.status === "loading",
    status.status === "error" || telemetry.status === "error",
  );
  const dealerInfo = dealerSummary(
    dealer.status === "ready" ? dealer.data : null,
  );
  const count =
    appointments.status === "ready"
      ? appointmentCount(appointments.data)
      : null;
  const reading = status.status === "loading" || telemetry.status === "loading";
  const detailsResource = detail === "dealer" ? dealer : appointments;
  const hasAppointments =
    appointments.status === "ready" && hasReturnedContent(appointments.data);

  /** Refresh only the two existing vehicle reads, without requesting a vehicle wake-up or command. */
  function refreshVehicle() {
    status.reload();
    telemetry.reload();
  }

  return (
    <div className="overview-page">
      <section
        className="overview-readings"
        aria-labelledby="overview-readings-title"
      >
        <div className="overview-section-heading">
          <div>
            <h2 id="overview-readings-title">Vehicle readings</h2>
          </div>
          <button
            className="overview-refresh"
            disabled={
              reading || (!canRead("vehicle-status") && !canRead("telemetry"))
            }
            onClick={refreshVehicle}
            aria-label="Refresh live vehicle reads"
          >
            <RefreshCw size={15} />
            <span>{reading ? "Reading…" : "Refresh"}</span>
          </button>
        </div>
        <div className="overview-metrics">
          <ReadingCard
            label={vehicle.electric ? "Battery level" : "Fuel level"}
            icon={vehicle.electric ? BatteryCharging : Fuel}
            reading={snapshot.energy}
            loading={
              vehicle.electric ? telemetry.status === "loading" : reading
            }
            percentage
          />
          <ReadingCard
            label="Range"
            icon={Route}
            reading={snapshot.range}
            loading={reading}
          />
          <ReadingCard
            label="Odometer"
            icon={Gauge}
            reading={snapshot.odometer}
            loading={reading}
          />
        </div>
        {telemetry.status !== "loading" && (
          <ReadState resource={telemetry} label="additional telemetry" />
        )}
      </section>

      <div className="overview-main-grid">
        <section
          className="overview-vehicle"
          aria-labelledby="overview-vehicle-name"
        >
          <div className="overview-vehicle-top">
            <span className="overview-powertrain">
              {vehicle.electric ? (
                <BatteryCharging size={13} />
              ) : (
                <CarFront size={13} />
              )}
              {vehicle.electric ? "Electric" : "Toyota i-Connect"}
            </span>
          </div>
          <div className="overview-vehicle-name">
            <h2 id="overview-vehicle-name">{vehicle.name}</h2>
            {vehicle.grade &&
              vehicle.grade.trim().toLowerCase() !==
                vehicle.name.trim().toLowerCase() && <p>{vehicle.grade}</p>}
            <span className="overview-registration">
              {vehicle.registration || "Registration not provided"}
              {vehicle.year && <span> · {vehicle.year}</span>}
            </span>
          </div>
          <div className="overview-stage">
            <span aria-hidden="true">TOYOTA</span>
            <div className="overview-platform" aria-hidden="true" />
            {renderVehicle(vehicle)}
          </div>
          <div className="overview-vehicle-foot">
            <button onClick={() => onNavigate("garage")}>
              Vehicle details
              <ArrowUpRight size={17} />
            </button>
          </div>
        </section>

        <section
          className="overview-status"
          aria-labelledby="overview-status-title"
        >
          <div className="overview-card-heading">
            <div>
              <h2 id="overview-status-title">Vehicle status</h2>
            </div>
            <span className="overview-heading-icon">
              <ShieldCheck size={20} />
            </span>
          </div>
          <div className="overview-status-body">
            <ReadState resource={status} label="vehicle status" />
            {status.status === "ready" &&
              renderStatus(record(payload(status.data)))}
          </div>
          <button
            className="overview-card-link"
            onClick={() => onNavigate("health")}
          >
            View vehicle health
            <ArrowRight size={16} />
          </button>
        </section>
      </div>

      <section
        className="overview-services"
        aria-labelledby="overview-services-title"
      >
        <div className="overview-services-intro">
          <div>
            <h2 id="overview-services-title">Quick access</h2>
          </div>
        </div>
        <div className="overview-shortcuts">
          {SHORTCUTS.map(({ page, label, icon: Icon }) => (
            <button key={page} onClick={() => onNavigate(page)}>
              <span className="overview-shortcut-icon">
                <Icon size={21} />
                <ArrowUpRight size={13} />
              </span>
              <strong>{label}</strong>
            </button>
          ))}
        </div>
      </section>

      <div className="overview-care-grid">
        <section
          className="overview-care-card"
          aria-labelledby="overview-dealer-title"
        >
          <div className="overview-card-heading">
            <div>
              <h2 id="overview-dealer-title">Preferred dealer</h2>
            </div>
            <span className="overview-heading-icon">
              <Building2 size={20} />
            </span>
          </div>
          <ReadState resource={dealer} label="preferred dealer" />
          {dealer.status === "ready" && (
            <div className="overview-dealer">
              <h3>
                {dealerInfo.name ||
                  (dealerInfo.hasDetails
                    ? "Preferred dealer details"
                    : "No preferred dealer")}
              </h3>
              {dealerInfo.address && (
                <p>
                  <MapPin size={15} />
                  <span>
                    {dealerInfo.address}
                    {dealerInfo.locality && (
                      <small>{dealerInfo.locality}</small>
                    )}
                  </span>
                </p>
              )}
              {!dealerInfo.address && dealerInfo.locality && (
                <p>
                  <MapPin size={15} />
                  <span>{dealerInfo.locality}</span>
                </p>
              )}
              {dealerInfo.phone && (
                <p>
                  <Phone size={14} />
                  <span>
                    {dealerInfo.phone}
                    <small>Service contact</small>
                  </span>
                </p>
              )}
            </div>
          )}
          <div className="overview-care-footer">
            {dealer.status === "ready" && dealerInfo.hasDetails && (
              <button onClick={() => setDetail("dealer")}>
                Dealer details
                <ArrowUpRight size={16} />
              </button>
            )}
            {dealer.status === "ready" && !dealerInfo.hasDetails && (
              <button
                aria-label="Refresh preferred dealer"
                onClick={dealer.reload}
              >
                <RefreshCw size={14} />
                Refresh
              </button>
            )}
          </div>
        </section>

        <section
          className="overview-care-card"
          aria-labelledby="overview-appointments-title"
        >
          <div className="overview-card-heading">
            <div>
              <h2 id="overview-appointments-title">Service appointments</h2>
            </div>
            <span className="overview-heading-icon">
              <CalendarDays size={20} />
            </span>
          </div>
          <ReadState resource={appointments} label="service appointments" />
          {appointments.status === "ready" && (
            <div className="overview-appointments">
              <span className="overview-appointment-icon">
                <CalendarDays size={25} />
              </span>
              <div>
                <h3>
                  {count === 0
                    ? "No appointments"
                    : !hasAppointments
                      ? "Appointment information unavailable"
                      : count === null
                        ? "Appointment details"
                        : `${count} appointment${count === 1 ? "" : "s"}`}
                </h3>

                {hasAppointments && count !== 0 && (
                  <button
                    className="overview-inline-link"
                    onClick={() => setDetail("appointments")}
                  >
                    View appointment details
                    <ArrowUpRight size={14} />
                  </button>
                )}
              </div>
            </div>
          )}
          <div className="overview-care-footer">
            <button onClick={() => onNavigate("service")}>
              Service & care
              <ArrowRight size={16} />
            </button>
          </div>
        </section>
      </div>

      {detail && (
        <Dialog
          title={
            detail === "dealer" ? "Preferred dealer" : "Service appointments"
          }
          onClose={() => setDetail(null)}
        >
          <button
            className="overview-refresh"
            disabled={detailsResource.status === "loading"}
            onClick={detailsResource.reload}
          >
            <RefreshCw size={15} />
            Refresh
          </button>
          <ReadState
            resource={detailsResource}
            label={
              detail === "dealer" ? "preferred dealer" : "service appointments"
            }
          />
          {detailsResource.status === "ready" &&
            renderData(detailsResource.data)}
        </Dialog>
      )}
    </div>
  );
}

/** Keep pending placeholders in the value slot; reserve the caption for a confirmed missing reading. */
function ReadingCard({
  label,
  icon: Icon,
  reading,
  loading,
  percentage = false,
}: {
  label: string;
  icon: LucideIcon;
  reading: OverviewReading;
  loading: boolean;
  percentage?: boolean;
}) {
  const showMeter =
    percentage &&
    reading.unit === "%" &&
    reading.value !== null &&
    reading.value >= 0 &&
    reading.value <= 100;
  return (
    <article
      className="overview-metric"
      aria-label={label}
      aria-busy={loading && reading.value === null}
    >
      <div className="overview-metric-label">
        <span>
          <Icon size={16} />
          {label}
        </span>
      </div>
      <div className="overview-metric-value">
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
        {showMeter && (
          <div className="overview-energy-track" aria-hidden="true">
            <span style={{ width: `${reading.value}%` }} />
          </div>
        )}
      </div>
      {reading.value === null && !loading && <p>Not available</p>}
    </article>
  );
}

/** Failures stay local to each read, so one unsupported service cannot erase successful vehicle information. */
function ReadState({
  resource,
  label,
}: {
  resource: OverviewResource;
  label: string;
}) {
  if (resource.status === "ready") return null;
  if (resource.status === "loading")
    return (
      <div className="overview-loading" role="status">
        <RefreshCw size={16} />
        <span>Loading {label}…</span>
      </div>
    );
  if (resource.status === "unavailable")
    return (
      <div className="overview-unavailable">
        <Info size={17} />
        <p>Currently unavailable.</p>
      </div>
    );
  return (
    <div className="overview-read-error" role="alert">
      <Info size={17} />
      <div>
        <strong>We couldn’t load {label}.</strong>
        <p>{resource.error}</p>
      </div>
      <button onClick={resource.reload} aria-label={`Retry ${label}`}>
        <RefreshCw size={15} />
        Retry
      </button>
    </div>
  );
}
