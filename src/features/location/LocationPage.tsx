import { ExternalLink, LockKeyhole, MapPin, RefreshCw } from "lucide-react";
import { canReadAutomatically } from "../../domain/capabilities";
import { sameReportTime } from "../../domain/time";
import { Loading, ReadError } from "../../shared/components/ReadState";
import type { PortalProps } from "../../shared/types";
import { Card, Empty } from "../../shared/ui";
import { useResource } from "../../shared/use-resource";
import {
  usePublishVehicleReport,
  useVehicleReport,
} from "../../shared/vehicle-report";
import { openStreetMapUrl, vehicleLocation } from "./model";
import VehicleMap from "./VehicleMap";

/** Match native Find my car's status read, retaining VIN/session isolation and excluding refresh commands/subscriptions. */
export function LocationPage({ vehicle, catalog }: PortalProps) {
  const readable = canReadAutomatically(
    catalog.find((operation) => operation.id === "vehicle-status"),
    Boolean(vehicle),
  );
  const resource = useResource(
    "vehicle-status",
    vehicle?.vin || null,
    readable,
  );
  const location = vehicleLocation(resource.data);
  const report = useVehicleReport();
  usePublishVehicleReport(
    vehicle?.vin || "",
    {
      statusReportedAt: location.statusReportedAt,
      telemetryReportedAt: report?.telemetryReportedAt || null,
    },
    resource.status === "loading",
    resource.status === "error",
  );
  return (
    <Card
      title="Last known location"
      action={
        readable && (
          <button
            className="icon-button"
            aria-label="Refresh location"
            disabled={resource.status === "loading"}
            onClick={resource.reload}
          >
            <RefreshCw size={16} />
          </button>
        )
      }
    >
      {!readable && <Empty icon={LockKeyhole} title="Location unavailable" />}
      {readable && resource.status === "loading" && (
        <Loading text="Loading location…" />
      )}
      {resource.status === "error" && <ReadError resource={resource} />}
      {resource.status === "ready" &&
        (location.position ? (
          <div className="vehicle-location">
            <VehicleMap
              key={`${vehicle?.vin}:${location.position.lat}:${location.position.lng}`}
              lat={location.position.lat}
              lng={location.position.lng}
            />
            <div className="vehicle-location-details">
              <div>
                <p className="vehicle-location-coordinates">
                  <MapPin size={16} aria-hidden="true" />
                  {location.position.lat.toFixed(6)}°,{" "}
                  {location.position.lng.toFixed(6)}°
                </p>
                {location.address && <p>{location.address}</p>}
                {location.acquiredAt &&
                  !sameReportTime(
                    location.acquiredAt,
                    location.statusReportedAt,
                  ) && (
                    <p className="vehicle-location-time">
                      Position reported{" "}
                      <time dateTime={location.acquiredAt}>
                        {new Date(location.acquiredAt).toLocaleString()}
                      </time>
                    </p>
                  )}
              </div>
              <a
                className="button secondary"
                href={openStreetMapUrl(location.position)}
                target="_blank"
                rel="noreferrer"
              >
                Open in OpenStreetMap <ExternalLink size={15} />
              </a>
            </div>
          </div>
        ) : (
          <Empty
            icon={MapPin}
            title="Location unavailable"
            text="Toyota did not provide valid coordinates."
          />
        ))}
    </Card>
  );
}
