import { record, textField } from "../../domain/value";
import { payload } from "../../services/toyota/response";

export interface DealerSummary {
  name: string | null;
  address: string | null;
  locality: string | null;
  phone: string | null;
  hasDetails: boolean;
}

/** Summarize only observed dealer fields; the complete read remains available on demand. */
export function dealerSummary(value: unknown): DealerSummary {
  const data = payload(value);
  const dealer = record(Array.isArray(data) ? data[0] : data);
  const addressParts = [
    dealer.address1,
    dealer.address2,
    dealer.address3,
    dealer.address4,
  ]
    .map(textField)
    .filter(Boolean);
  const locality = [dealer.city, dealer.state, dealer.zip]
    .map(textField)
    .filter(Boolean)
    .join(", ");
  return {
    name: textField(dealer.dealerName),
    address: textField(dealer.address) || addressParts.join(", ") || null,
    locality: locality || null,
    phone: textField(dealer.servicePhoneNumber) || textField(dealer.phone),
    hasDetails: Object.keys(dealer).length > 0,
  };
}

/** Count only explicit appointment collections; an unfamiliar object is never an invented appointment. */
export function appointmentCount(value: unknown): number | null {
  const data = payload(value);
  const rows = Array.isArray(data) ? data : record(data).appointments;
  return Array.isArray(rows) ? rows.length : null;
}

/** Preserve model consumers while shared readings have a single feature-independent owner. */
export type { OverviewReading, OverviewSnapshot } from "../../domain/readings";
export { reportTimestamp } from "../../domain/time";
export { hasReturnedContent } from "../../services/toyota/response";
export { overviewSnapshot } from "../../services/toyota/vehicle-readings";
