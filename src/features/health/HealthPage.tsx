import { payload } from "../../services/toyota/response";
import { DataView } from "../../shared/components/DataView";
import { VehicleStatus } from "../../shared/components/VehicleStatus";
import type { PortalProps } from "../../shared/types";
import VehicleHealthPage from "./VehicleHealthPage";

/** Compose Vehicle Health with the existing safe status and returned-data renderers. */
export function HealthPage({ vehicle, catalog }: PortalProps) {
  return vehicle ? (
    <VehicleHealthPage
      key={vehicle.vin}
      vehicle={vehicle}
      catalog={catalog}
      renderStatus={(data) => <VehicleStatus data={data} />}
      renderData={(data) => <DataView value={payload(data)} />}
    />
  ) : null;
}
