import { CarFront } from "lucide-react";
import { AccountPage } from "../features/account/AccountPage";
import { CatalogPage, isCatalogPage } from "../features/catalog/CollectionPage";
import { GaragePage } from "../features/garage/GaragePage";
import { HealthPage } from "../features/health/HealthPage";
import { LocationPage } from "../features/location/LocationPage";
import { LiveOverview } from "../features/overview/OverviewRoute";
import { RemotePage } from "../features/remote/RemotePage";
import SafetyPage from "../features/safety/SafetyPage";
import { TripsPage } from "../features/trips/TripsPage";
import { payload } from "../services/toyota/response";
import { DataView } from "../shared/components/DataView";
import { Loading, ReadError } from "../shared/components/ReadState";
import type { Page } from "../shared/types";
import { Card, Empty } from "../shared/ui";
import type { ApplicationState } from "./use-application-state";

/** Compose authenticated feature routes; account-level pages remain usable without a selected vehicle. */
export function AppRoutes({
  state,
  page,
  onNavigate: go,
}: {
  state: ApplicationState;
  page: Page;
  onNavigate: (page: Page) => void;
}) {
  const {
    session,
    catalog,
    authenticated,
    vehicle,
    garage,
    parsedGarage,
    signOut,
    setSelectedVin,
  } = state;
  if (!authenticated) return null;
  const props = { vehicle, catalog };
  return (
    <>
      {garage.status === "loading" && (
        <Loading text="Loading your Toyota garage…" />
      )}
      {garage.status === "error" && <ReadError resource={garage} />}
      {parsedGarage.error && (
        <div className="notice warning" role="alert">
          {parsedGarage.error}
        </div>
      )}
      {garage.status === "ready" &&
        parsedGarage.vehicles.length === 0 &&
        !parsedGarage.error && (
          <Card>
            <Empty icon={CarFront} title="No vehicles available" />
          </Card>
        )}
      {(vehicle || ["notifications", "settings", "explore"].includes(page)) && (
        <>
          {page === "overview" && <LiveOverview {...props} onNavigate={go} />}
          {page === "remote" && <RemotePage {...props} />}
          {page === "health" && <HealthPage {...props} />}
          {page === "location" && <LocationPage {...props} />}
          {page === "trips" && <TripsPage {...props} />}
          {isCatalogPage(page) && (
            <CatalogPage key={page} {...props} page={page} />
          )}
          {page === "safety" && vehicle && (
            <SafetyPage
              key={vehicle.vin}
              vehicle={vehicle}
              catalog={catalog}
              renderData={(value) => <DataView value={payload(value)} />}
            />
          )}

          {page === "garage" && (
            <GaragePage
              {...props}
              vehicles={parsedGarage.vehicles}
              onSelect={setSelectedVin}
            />
          )}

          {page === "settings" && (
            <AccountPage {...props} session={session} onSignOut={signOut} />
          )}
        </>
      )}
    </>
  );
}
