import { ArrowRight } from "lucide-react";
import type { LiveVehicle } from "../../domain/vehicle";
import { VehicleImage } from "../../shared/components/VehicleImage";
import type { PortalProps } from "../../shared/types";
import { Card } from "../../shared/ui";
import { CollectionPage } from "../catalog/CollectionPage";

/** Vehicle selection is local; garage data comes only from the authenticated account. */
export function GaragePage({
  vehicles,
  vehicle,
  catalog,
  onSelect,
}: PortalProps & { vehicles: LiveVehicle[]; onSelect: (vin: string) => void }) {
  const props = { vehicle, catalog };
  return (
    <>
      <div className="garage-grid live-garage">
        {vehicles.map((v) => (
          <Card
            key={v.vin}
            className={
              v.vin === vehicle?.vin ? "garage-card selected" : "garage-card"
            }
          >
            <span className="badge">{v.electric ? "ELECTRIC" : "TOYOTA"}</span>
            <VehicleImage vehicle={v} />
            <h2>{v.name}</h2>
            <p>{v.registration || "Registration not provided"}</p>
            <button
              className="button secondary full"
              onClick={() => onSelect(v.vin)}
            >
              {v.vin === vehicle?.vin ? "Selected" : "Select vehicle"}
              <ArrowRight size={15} />
            </button>
          </Card>
        ))}
      </div>
      <CollectionPage {...props} items={["vehicle-detail", "vehicle-specs"]} />
    </>
  );
}
