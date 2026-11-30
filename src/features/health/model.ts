import { reportTimestamp } from "../../domain/time";
import { record, textField } from "../../domain/value";
import { hasReturnedContent, payload } from "../../services/toyota/response";

export interface HealthReportSummary {
  hasContent: boolean;
  lastServiceDate: string | null;
  lastServiceOdometer: string | null;
  lastService: string | null;
  nextService: string | null;
  alertCount: number | null;
  campaignCount: number | null;
  recordedAt: string | null;
  createdAt: string | null;
}

/** Only an explicit array establishes a count; absent or unfamiliar collections stay unknown. */
export function returnedCount(value: unknown): number | null {
  return Array.isArray(value) ? value.length : null;
}

/** Present observed health-report fields without calculating due dates, a health score, or an all-clear state. */
export function healthReportSummary(value: unknown): HealthReportSummary {
  const report = record(payload(value));
  const maintenance = record(report.maintenanceStatus);
  return {
    hasContent: hasReturnedContent(value),
    lastServiceDate: reportTimestamp(maintenance.lastServiceDate),
    lastServiceOdometer: textField(maintenance.lastServiceOdometer),
    lastService: textField(maintenance.lastPMServiceDone),
    nextService: textField(maintenance.nextPMService),
    alertCount: returnedCount(report.currentVehicleAlerts),
    campaignCount: returnedCount(report.serviceCampaigns),
    recordedAt: reportTimestamp(record(report.vehicleStatus).recordedDateTime),
    createdAt: reportTimestamp(record(report.metadata).createdAt),
  };
}

/** The native health-status response uses a singular warning collection; other shapes are not silently cleared. */
export function healthWarningCount(value: unknown): number | null {
  return returnedCount(record(payload(value)).warning);
}
