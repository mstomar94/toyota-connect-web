import { ArrowRight, CarFront, ChevronDown, CircleHelp } from "lucide-react";
import type { ReactNode } from "react";
import { LoginPage } from "../features/auth/LoginPage";
import { LocalArtwork } from "../shared/components/LocalArtwork";
import { VehicleReportProvider } from "../shared/vehicle-report";
import { NAV, PAGE_DESCRIPTIONS } from "./navigation";
import { ApplicationNotices } from "./ApplicationNotices";
import { AppHeader } from "./AppHeader";
import type { ApplicationState } from "./use-application-state";
import type { HashNavigation } from "./use-hash-navigation";

interface LayoutProps {
  state: ApplicationState;
  navigation: HashNavigation;
  children: ReactNode;
}

/** Gate navigation on authentication; share vehicle freshness only inside the authenticated shell. */
export function AppLayout(props: LayoutProps) {
  const { state, navigation } = props;
  /** A completed user-driven login opens Overview; restored sessions retain their existing deep link. */
  async function signedIn() {
    navigation.go("overview");
    await state.signedIn();
  }
  if (!state.authenticated)
    return (
      <LoginPage
        session={state.session}
        onSignedIn={signedIn}
        gatewayError={Boolean(state.connectionError)}
      >
        <ApplicationNotices state={state} />
      </LoginPage>
    );
  return (
    <VehicleReportProvider vin={props.state.vehicle?.vin || null}>
      <AppShell {...props} />
    </VehicleReportProvider>
  );
}

/** Compose the shell with one full-card native vehicle picker, shared navigation/header, and feature content. */
function AppShell({ state, navigation, children }: LayoutProps) {
  const { vehicle, parsedGarage, setSelectedVin } = state;
  const { page, go, menuOpen, setMenuOpen } = navigation;
  return (
    <div className="app-shell live-app">
      {menuOpen && (
        <button
          className="sidebar-scrim"
          aria-label="Close navigation"
          onClick={() => setMenuOpen(false)}
        />
      )}
      <aside className={`sidebar ${menuOpen ? "is-open" : ""}`}>
        <a href="#overview" className="brand" onClick={() => go("overview")}>
          <LocalArtwork
            src="/assets/toyota-logo.webp"
            fallback="/assets/brand-mark.svg"
            alt="Toyota"
          />
          <span>
            i-Connect<small>YOUR WORLD. CONNECTED.</small>
          </span>
        </a>
        <div className="sidebar-vehicle">
          <div className="vehicle-avatar">
            <CarFront size={24} />
          </div>
          <div>
            {parsedGarage.vehicles.length > 0 ? (
              <>
                <strong aria-hidden="true">{vehicle?.name}</strong>
                <select
                  aria-label="Select vehicle"
                  aria-describedby="selected-vehicle-registration"
                  value={vehicle?.vin || ""}
                  onChange={(event) => setSelectedVin(event.target.value)}
                >
                  {parsedGarage.vehicles.map((item) => (
                    <option key={item.vin} value={item.vin}>
                      {item.name}
                      {item.registration ? ` · ${item.registration}` : ""}
                    </option>
                  ))}
                </select>
              </>
            ) : (
              <strong>Your connected Toyota</strong>
            )}
            <span id="selected-vehicle-registration">
              {vehicle?.registration || "Choose your vehicle"}
            </span>
          </div>
          {parsedGarage.vehicles.length > 0 && (
            <ChevronDown size={15} aria-hidden="true" />
          )}
        </div>
        <nav aria-label="Main navigation">
          {(["drive", "own", "account"] as const).map((group) => (
            <div className="nav-group" key={group}>
              <div className="nav-label">
                {group === "drive"
                  ? "YOUR DRIVE"
                  : group === "own"
                    ? "YOUR TOYOTA"
                    : "ACCOUNT"}
              </div>
              {NAV.filter((n) => n.group === group).map(
                ({ id, label, icon: Icon }) => (
                  <button
                    key={id}
                    className={`nav-item ${page === id ? "active" : ""}`}
                    aria-current={page === id ? "page" : undefined}
                    onClick={() => go(id)}
                  >
                    <Icon size={19} />
                    <span>{label}</span>
                    {id === "charging" && <span className="nav-new">EV</span>}
                  </button>
                ),
              )}
            </div>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="help-card">
            <CircleHelp size={20} />
            <strong>Help & connection</strong>

            <button onClick={() => go("settings")}>
              Connection details <ArrowRight size={15} />
            </button>
          </div>
          <div className="sidebar-foot">
            <span className="green-dot" />
            Connected
          </div>
        </div>
      </aside>
      <div className="main-shell">
        <AppHeader
          key={page}
          page={page}
          session={state.session}
          catalog={state.catalog}
          hasVehicle={Boolean(vehicle)}
          onNavigate={go}
          onOpenNavigation={() => setMenuOpen(true)}
          onSignOut={state.signOut}
        />
        <main id="main-content">
          <div className="page-heading overview-heading">
            <div>
              <h1>{NAV.find((n) => n.id === page)?.label}</h1>
              <p>{PAGE_DESCRIPTIONS[page]}</p>
            </div>
          </div>
          <ApplicationNotices state={state} />
          {children}
          <footer className="page-footer">
            <span>
              TOYOTA <i /> Your world. Connected.
            </span>
          </footer>
        </main>
      </div>
    </div>
  );
}
