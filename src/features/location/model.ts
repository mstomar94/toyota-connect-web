import { reportTimestamp } from "../../domain/time";
import { coordinates } from "../../domain/validation";
import { record, textField } from "../../domain/value";
import { payload } from "../../services/toyota/response";

/** The native Find my car screen reads status coordinates and its separately acquired position timestamp. */
export function vehicleLocation(value: unknown) {
  const data = record(payload(value));
  return {
    position: coordinates(data.latitude, data.longitude),
    address: textField(data.address),
    acquiredAt: reportTimestamp(data.locationAcquisitionDatetime),
    statusReportedAt: reportTimestamp(data.occurrenceDate),
  };
}

/** Keep the precise pin in the browser; external map navigation is a separate, explicit user action. */
export function openStreetMapUrl(position: { lat: number; lng: number }) {
  const { lat, lng } = position;
  return `https://www.openstreetmap.org/?mlat=${encodeURIComponent(lat)}&mlon=${encodeURIComponent(lng)}#map=16/${lat}/${lng}`;
}
