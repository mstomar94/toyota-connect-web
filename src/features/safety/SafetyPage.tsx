import type { LucideIcon } from "lucide-react";
import {
  ArrowDownRight,
  ArrowRight,
  Clock3,
  Gauge,
  Info,
  KeyRound,
  LifeBuoy,
  MapPin,
  RefreshCw,
  Route,
  Shield,
  ShieldCheck,
  Users,
} from "lucide-react";
import type { KeyboardEvent, ReactNode } from "react";
import { useId, useMemo, useState } from "react";
import { canReadAutomatically } from "../../domain/capabilities";
import type { LiveVehicle } from "../../domain/vehicle";
import type { OperationInfo } from "../../services/toyota/contracts";
import { Card, Dialog, Empty } from "../../shared/ui";
import { useResource } from "../../shared/use-resource";
import type { GuestProfile, RuleId } from "./model";
import { parseGuestProfiles, profileStatus, ruleStatus } from "./model";

/** Route-level groups keep unrelated safety reads on demand. */
const SECTIONS = [
  { id: "drivers", label: "Guest drivers", icon: Users },
  { id: "security", label: "Vehicle security", icon: ShieldCheck },
  { id: "assistance", label: "Roadside assistance", icon: LifeBuoy },
] as const;
type SafetySection = (typeof SECTIONS)[number]["id"];
/** Only these read operations can be selected by this page. */
const READS = {
  drivers: [{ id: "guest-profile", label: "Driver profiles" }],
  security: [
    { id: "security-status", label: "Immobilization status" },
    { id: "theft-status", label: "Theft alarm" },
  ],
  assistance: [
    { id: "rsa-cases", label: "Assistance history" },
    { id: "rsa-problems", label: "Assistance categories" },
  ],
};
/** Icons are visual signposts only; returned settings provide all status information. */
const RULE_ICONS: Record<RuleId, LucideIcon> = {
  speed: Gauge,
  geoFence: MapPin,
  driveDistance: Route,
  curfew: Clock3,
  driveDuration: Clock3,
  seatBelt: ShieldCheck,
  ignition: KeyRound,
};

/** Read-only safety workspace shares the existing cancellation and vehicle-isolation contract. */
export default function SafetyPage({
  vehicle,
  catalog,
  renderData,
}: {
  vehicle: LiveVehicle;
  catalog: OperationInfo[];
  renderData: (value: unknown) => ReactNode;
}) {
  const [section, setSection] = useState<SafetySection>("drivers");
  const [selectedRead, setSelectedRead] = useState("guest-profile");
  const [profile, setProfile] = useState<GuestProfile | null>(null);
  const tabPrefix = useId();
  const operation = catalog.find((entry) => entry.id === selectedRead);
  const resource = useResource(
    selectedRead,
    vehicle.vin,
    canReadAutomatically(operation, true),
  );
  const parsed = useMemo(() => {
    if (section !== "drivers" || resource.status !== "ready")
      return { profiles: [], error: null };
    try {
      return { profiles: parseGuestProfiles(resource.data), error: null };
    } catch (error) {
      return {
        profiles: [],
        error:
          error instanceof Error
            ? error.message
            : "Unable to read driver profiles.",
      };
    }
  }, [section, resource.status, resource.data]);
  const ready = resource.status === "ready" && !parsed.error;
  const activeCount = parsed.profiles.filter(
    (entry) => entry.active === true,
  ).length;
  const unknownCount = parsed.profiles.filter(
    (entry) => entry.active === null,
  ).length;

  /** Changing a section selects its first read; no writes or eager background reads are issued. */
  function selectSection(next: SafetySection) {
    setSection(next);
    setSelectedRead(READS[next][0].id);
    setProfile(null);
  }

  /** WAI-ARIA automatic tabs support arrows, Home and End with a single tab stop. */
  function onTabKey(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const next =
      event.key === "ArrowRight"
        ? (index + 1) % SECTIONS.length
        : event.key === "ArrowLeft"
          ? (index + SECTIONS.length - 1) % SECTIONS.length
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? SECTIONS.length - 1
              : null;
    if (next === null) return;
    event.preventDefault();
    selectSection(SECTIONS[next].id);
    document.getElementById(`${tabPrefix}-${SECTIONS[next].id}`)?.focus();
  }

  return (
    <div className="safety-page">
      <div className="safety-tabs" role="tablist" aria-label="Safety features">
        {SECTIONS.map(({ id, label, icon: Icon }, index) => (
          <button
            key={id}
            role="tab"
            id={`${tabPrefix}-${id}`}
            aria-selected={section === id}
            aria-controls={`${tabPrefix}-panel`}
            tabIndex={section === id ? 0 : -1}
            onKeyDown={(event) => onTabKey(event, index)}
            onClick={() => selectSection(id)}
          >
            <Icon size={18} />
            <span>{label}</span>
            <ArrowDownRight size={16} />
          </button>
        ))}
      </div>

      <section
        role="tabpanel"
        id={`${tabPrefix}-panel`}
        aria-labelledby={`${tabPrefix}-${section}`}
        tabIndex={0}
      >
        <div className="safety-section-heading">
          <div>
            <h2>
              {section === "drivers"
                ? "Guest drivers"
                : section === "security"
                  ? "Vehicle security"
                  : "Roadside assistance"}
            </h2>
          </div>
          <button
            className="safety-refresh"
            disabled={
              resource.status === "loading" ||
              !canReadAutomatically(operation, true)
            }
            onClick={resource.reload}
            aria-label="Refresh safety information"
          >
            <RefreshCw size={16} />
            <span>Refresh</span>
          </button>
        </div>

        {section !== "drivers" && (
          <div
            className="safety-read-options"
            role="group"
            aria-label="Information to view"
          >
            {READS[section].map((read) => (
              <button
                key={read.id}
                aria-pressed={selectedRead === read.id}
                onClick={() => setSelectedRead(read.id)}
              >
                {read.label}
              </button>
            ))}
          </div>
        )}

        <div
          className={`safety-workspace ${section !== "drivers" ? "is-full-width" : ""}`}
        >
          <div
            className="safety-primary"
            aria-busy={resource.status === "loading"}
          >
            {resource.status === "loading" && (
              <div className="safety-skeleton" role="status">
                <span className="sr-only">Loading safety information…</span>
                {[0, 1, 2, 3].map((id) => (
                  <div key={id}>
                    <i />
                    <i />
                    <i />
                  </div>
                ))}
              </div>
            )}
            {(resource.status === "error" || parsed.error) && (
              <Card>
                <Empty
                  icon={Info}
                  title="We couldn’t load this information."
                  text={parsed.error || resource.error || "Please try again."}
                  action={
                    <button
                      className="button secondary"
                      onClick={resource.reload}
                    >
                      Try again <RefreshCw size={15} />
                    </button>
                  }
                />
              </Card>
            )}
            {resource.status === "unavailable" && (
              <Card>
                <Empty
                  icon={Shield}
                  title="This information isn’t available."
                />
              </Card>
            )}
            {ready &&
              section === "drivers" &&
              (parsed.profiles.length ? (
                <div className="driver-grid">
                  {parsed.profiles.map((entry, index) => (
                    <DriverCard
                      key={`${entry.key}-${index}`}
                      profile={entry}
                      index={index}
                      onView={() => setProfile(entry)}
                    />
                  ))}
                </div>
              ) : (
                <Card>
                  <Empty icon={Users} title="No guest-driver profiles yet." />
                </Card>
              ))}
            {ready && section !== "drivers" && (
              <Card
                title={
                  READS[section].find((read) => read.id === selectedRead)?.label
                }
                className="safety-result"
              >
                {renderData(resource.data)}
              </Card>
            )}
          </div>
          {section === "drivers" && (
            <aside
              className="safety-aside"
              aria-label="About your safety settings"
            >
              <div className="safety-summary">
                <div className="safety-count">
                  <strong>{ready ? parsed.profiles.length : "—"}</strong>
                  <Users size={22} />
                </div>
                <h3>Driver profiles</h3>
                <p>
                  {ready
                    ? `${activeCount} active${unknownCount ? ` · ${unknownCount} with unknown status` : ""}`
                    : "Loading…"}
                </p>
              </div>
            </aside>
          )}
        </div>
      </section>
      {profile && (
        <Dialog title={profile.name} onClose={() => setProfile(null)}>
          <div className="driver-dialog-intro">
            <span
              className={`driver-badge ${profile.active === true ? "is-active" : ""}`}
            >
              {profileStatus(profile.active)}
            </span>
            <p>Profile status and individual rules are independent.</p>
          </div>
          <div className="driver-rule-details">
            {profile.rules.map((rule) => {
              const Icon = RULE_ICONS[rule.id];
              return (
                <section key={rule.id}>
                  <div className="driver-rule-title">
                    <Icon size={19} />
                    <h3>{rule.label}</h3>
                    <span>{ruleStatus(rule)}</span>
                  </div>
                  {rule.details.length ? (
                    <dl>
                      {rule.details.map((detail) => (
                        <div key={detail.label}>
                          <dt>{detail.label}</dt>
                          <dd>{detail.value}</dd>
                        </div>
                      ))}
                    </dl>
                  ) : (
                    <p>No additional settings.</p>
                  )}
                </section>
              );
            })}
          </div>
        </Dialog>
      )}
    </div>
  );
}

/** A compact profile never confuses configured rules with an active driver profile. */
function DriverCard({
  profile,
  index,
  onView,
}: {
  profile: GuestProfile;
  index: number;
  onView: () => void;
}) {
  return (
    <article
      className={`driver-card ${profile.active === true ? "is-active" : ""}`}
    >
      <div className="driver-card-top">
        <span className="driver-avatar">
          <Users size={23} />
        </span>
        <span className="driver-number">
          {String(index + 1).padStart(2, "0")}
        </span>
        <span
          className={`driver-badge ${profile.active === true ? "is-active" : ""}`}
        >
          <span />
          {profileStatus(profile.active)}
        </span>
      </div>
      <h3>{profile.name}</h3>

      <dl className="driver-limits">
        {profile.rules.slice(0, 4).map((rule) => {
          const Icon = RULE_ICONS[rule.id];
          return (
            <div key={rule.id}>
              <dt>
                <Icon size={15} />
                {rule.label}
              </dt>
              <dd
                className={
                  rule.enabled === true && rule.capable !== false ? "is-on" : ""
                }
              >
                {ruleStatus(rule)}
              </dd>
            </div>
          );
        })}
      </dl>
      <button
        className="driver-view"
        onClick={onView}
        aria-label={`View limits for ${profile.name}`}
      >
        View limits & alerts
        <ArrowRight size={17} />
      </button>
    </article>
  );
}
