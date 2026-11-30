export interface OverviewReading {
  value: number | null;
  unit: string;
  source: "Vehicle status" | "Telemetry" | null;
  reportedAt: string | null;
}

export interface OverviewSnapshot {
  energy: OverviewReading;
  range: OverviewReading;
  odometer: OverviewReading;
  statusReportedAt: string | null;
}

/** Independent native report dates; HTTP retrieval time never supplies a missing source date. */
export interface VehicleReportTimes {
  statusReportedAt: string | null;
  telemetryReportedAt: string | null;
}
