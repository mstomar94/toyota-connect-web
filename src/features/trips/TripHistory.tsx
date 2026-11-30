import { Clock3, Gauge, Route } from "lucide-react";
import { textField } from "../../domain/value";
import { payload } from "../../services/toyota/response";
import { DataView } from "../../shared/components/DataView";
import { StatusLine } from "../../shared/components/StatusLine";
import { telemetryText } from "../../shared/format";
import { Card, Empty, Metric } from "../../shared/ui";
import { tripHistory } from "./model";

/** Render every native historical row and preserve a returned summary even when its list is empty. */
export function TripHistory({
  value,
  electric,
  legacy,
}: {
  value: unknown;
  electric: boolean;
  legacy: boolean;
}) {
  const history = tripHistory(value);
  return (
    <>
      {history.summary && (
        <section className="trip-history-summary" aria-label="Trip summary">
          <h3>Trip summary</h3>
          <div className="summary-tiles">
            <Metric
              icon={Route}
              label="Distance driven"
              value={telemetryText(history.summary.distanceKm, "km")}
            />
            <Metric
              icon={Clock3}
              label="Time driven"
              value={telemetryText(history.summary.hoursDriven, "h")}
            />
            <Metric
              icon={Gauge}
              label="Average speed"
              value={telemetryText(history.summary.averageSpeedKph, "km/h")}
            />
          </div>
        </section>
      )}
      {history.problem ? (
        <>
          <div className="notice warning" role="alert">
            {history.problem}
          </div>
          <details className="returned-details">
            <summary>Response details</summary>
            <DataView value={payload(value)} />
          </details>
        </>
      ) : history.trips.length === 0 ? (
        <Empty icon={Route} title="No trips available" />
      ) : (
        <div className="live-trip-list">
          {history.trips.map((trip, index) => (
            <Card
              key={String(trip.tripId || index)}
              title={
                textField(trip.startDate) ||
                textField(trip.startDateTime) ||
                `Trip ${index + 1}`
              }
              subtitle={
                textField(trip.startTime) || textField(trip.start) || undefined
              }
            >
              <div className="summary-tiles compact">
                <Metric
                  icon={Route}
                  label="Distance"
                  value={telemetryText(trip.distanceDriven, "km")}
                />
                <Metric
                  icon={Clock3}
                  label="Duration"
                  value={telemetryText(trip.drivingTimeInMinutes, "min")}
                />
              </div>
              <StatusLine
                label={
                  electric
                    ? "Energy consumed"
                    : legacy
                      ? "Trip score"
                      : "Fuel economy"
                }
                value={telemetryText(
                  electric
                    ? trip.energyConsumed
                    : legacy
                      ? trip.tripScore
                      : trip.fuelEconomy,
                  electric ? "kWh" : legacy ? "/ 100" : "kmpl",
                )}
              />
              <DataView value={trip} collapsed />
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
