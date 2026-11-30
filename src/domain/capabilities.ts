import type { LiveVehicle } from "./vehicle";

/** Minimal capability contract keeps domain rules independent of Toyota transport DTOs. */
interface ReadAvailability {
  supported: boolean;
  write: boolean;
  requiresVehicle: boolean;
  parameters: readonly unknown[];
}

/** A supported business write never becomes a read merely because it appears in the catalog. */
export function canReadOperation(
  operation: ReadAvailability | undefined,
  hasVehicle: boolean,
): boolean {
  return Boolean(
    operation?.supported &&
      !operation.write &&
      (!operation.requiresVehicle || hasVehicle),
  );
}

/** Dashboard reads cannot invent required parameter values or run writes from a future catalog. */
export function canReadAutomatically(
  operation: ReadAvailability | undefined,
  hasVehicle: boolean,
): boolean {
  return (
    canReadOperation(operation, hasVehicle) &&
    operation?.parameters.length === 0
  );
}

/** Native navigation uses v3 only with drivingData; null drivingData selects v4 regardless of trip flags or powertrain. */
export function tripCapabilities(
  vehicle: LiveVehicle | null,
  hasDrivingSummary = false,
) {
  return {
    operation: hasDrivingSummary ? "trips" : "ev-trips",
    driverScore: vehicle?.featureFlags.trips === 1,
  };
}

/** Native boolean capabilities describe availability only; they never authorize command delivery. */
export function remoteCapabilities(vehicle: LiveVehicle) {
  return {
    lock: vehicle.capabilities.dlockUnlockCapable === true,
    engine: vehicle.capabilities.estartStopCapable === true,
    climate: vehicle.capabilities.acsettingEnabled === true,
    hazard: vehicle.capabilities.hazardCapable === true,
    windows: vehicle.capabilities.powerWindowCapable === true,
    trunk: vehicle.capabilities.trunkCapable === true,
    climateSchedules: vehicle.capabilities.climateScheduleCapable === true,
  };
}
