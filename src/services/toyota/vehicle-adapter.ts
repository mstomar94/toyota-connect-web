import { record, textField } from "../../domain/value";
import type { LiveVehicle } from "../../domain/vehicle";
import { payload } from "./response";

/** Adapt only the live VehicleList contract; no bundled fixture is a fallback. */
export function parseVehicles(value: unknown): LiveVehicle[] {
  const list = payload(value);
  if (!Array.isArray(list))
    throw new Error("Toyota vehicle-list payload is not an array.");
  return list.map((item) => {
    const v = record(item);
    const vin = textField(v.vin);
    if (!vin) throw new Error("Toyota returned a vehicle without a VIN.");
    const nickname = textField(v.nickName);
    const displayName =
      nickname?.trim().toUpperCase() === vin.trim().toUpperCase()
        ? null
        : nickname;
    const rawCapabilities = record(v.remoteServiceCapabilities);
    const capabilities = Object.fromEntries(
      Object.entries(rawCapabilities).filter(
        (entry): entry is [string, boolean] => typeof entry[1] === "boolean",
      ),
    );
    return {
      vin,
      name: displayName || textField(v.modelName) || "Toyota vehicle",
      grade: textField(v.modelDescription) || "",
      registration: textField(v.registrationNumber),
      year: textField(v.modelYear),
      generation: textField(v.generation),
      hwType: textField(v.hwType),
      asiCode: textField(v.asiCode),
      electric: v.evVehicle === true,
      image: textField(v.image),
      capabilities,
      featureFlags: record(v.features),
    };
  });
}
