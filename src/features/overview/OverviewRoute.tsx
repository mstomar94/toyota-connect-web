import { payload } from "../../services/toyota/response";
import { DataView } from "../../shared/components/DataView";
import { VehicleImage } from "../../shared/components/VehicleImage";
import { VehicleStatus } from "../../shared/components/VehicleStatus";
import type { Page, PortalProps } from "../../shared/types";
import OverviewPage from "./OverviewPage";

/** Compose the dashboard with existing safe image, status and returned-data renderers. */
export function LiveOverview({
  vehicle,
  catalog,
  onNavigate,
}: PortalProps & { onNavigate: (page: Page) => void }) {
  return vehicle ? (
    <OverviewPage
      key={vehicle.vin}
      vehicle={vehicle}
      catalog={catalog}
      onNavigate={onNavigate}
      renderVehicle={(selected) => (
        <VehicleImage vehicle={selected} className="hero-car" />
      )}
      renderStatus={(data) => <VehicleStatus data={data} />}
      renderData={(data) => <DataView value={payload(data)} />}
    />
  ) : null;
}
