import { RefreshCw } from "lucide-react";
import {
  canReadAutomatically,
  tripCapabilities,
} from "../../domain/capabilities";
import { payload } from "../../services/toyota/response";
import { DataView } from "../../shared/components/DataView";
import { ResourcePanel } from "../../shared/components/ResourcePanel";
import { Loading, ReadError } from "../../shared/components/ReadState";
import type { PortalProps } from "../../shared/types";
import { Card } from "../../shared/ui";
import { useResource } from "../../shared/use-resource";
import { hasDrivingSummary } from "./model";
import { TripHistory } from "./TripHistory";

/** Match native nullable drivingData routing; one scoped summary read feeds both routing and its visible panel. */
export function TripsPage(props: PortalProps) {
  const capabilities = tripCapabilities(props.vehicle);
  const readScore =
    capabilities.driverScore &&
    canReadAutomatically(
      props.catalog.find((operation) => operation.id === "driver-score"),
      Boolean(props.vehicle),
    );
  const score = useResource(
    "driver-score",
    props.vehicle?.vin || null,
    readScore,
  );
  const history = tripCapabilities(
    props.vehicle,
    readScore && score.status === "ready" && hasDrivingSummary(score.data),
  ).operation;
  return (
    <>
      {readScore && score.status === "loading" ? (
        <Card title="Trips">
          <Loading />
        </Card>
      ) : (
        <ResourcePanel
          {...props}
          id={history}
          render={(value) => (
            <TripHistory
              value={value}
              electric={props.vehicle?.electric === true}
              legacy={history === "trips"}
            />
          )}
        />
      )}
      {readScore && (
        <Card
          title="Driving score"
          subtitle="Last 30 days"
          action={
            <button
              className="icon-button"
              aria-label="Refresh Driving score"
              disabled={score.status === "loading"}
              onClick={score.reload}
            >
              <RefreshCw size={16} />
            </button>
          }
        >
          {score.status === "loading" && <Loading />}
          {score.status === "error" && <ReadError resource={score} />}
          {score.status === "ready" && <DataView value={payload(score.data)} />}
        </Card>
      )}
    </>
  );
}
