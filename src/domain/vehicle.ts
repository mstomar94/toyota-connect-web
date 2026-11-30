export interface LiveVehicle {
  vin: string;
  name: string;
  grade: string;
  registration: string | null;
  year: string | null;
  generation: string | null;
  hwType: string | null;
  asiCode: string | null;
  electric: boolean;
  image: string | null;
  capabilities: Record<string, boolean>;
  featureFlags: Record<string, unknown>;
}
