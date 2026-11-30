import type { LiveVehicle } from "../domain/vehicle";
import type { OperationInfo } from "../services/toyota/contracts";

export type Page =
  | "overview"
  | "remote"
  | "health"
  | "trips"
  | "location"
  | "service"
  | "safety"
  | "charging"
  | "garage"
  | "ownership"
  | "explore"
  | "notifications"
  | "settings";

export interface ResourceState {
  key: string;
  status: "loading" | "ready" | "error" | "unavailable";
  data: unknown;
  error: string | null;
  code: string | null;
  fetchedAt: number | null;
}

/** Shared route input keeps vehicle identity and operation availability explicit. */
export interface PortalProps {
  vehicle: LiveVehicle | null;
  catalog: OperationInfo[];
}
