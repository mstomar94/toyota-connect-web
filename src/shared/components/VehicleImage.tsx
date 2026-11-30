import { CarFront } from "lucide-react";
import { useEffect, useState } from "react";
import { isVehicleImageUrl } from "../../domain/validation";
import type { LiveVehicle } from "../../domain/vehicle";

/** Remote image hosts are bounded to Toyota asset origins observed in the package. */
export function VehicleImage({
  vehicle,
  className = "",
}: {
  vehicle: LiveVehicle;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const safe = isVehicleImageUrl(vehicle.image);
  useEffect(() => setFailed(false), [vehicle.image]);
  return safe && !failed ? (
    <img
      className={className}
      src={vehicle.image!}
      alt={vehicle.name}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
    />
  ) : (
    <div className="live-car-placeholder">
      <CarFront size={90} />
      <span>{vehicle.name}</span>
    </div>
  );
}
