/** Vehicle artwork may use only the package's observed HTTPS asset origins. */
export function isVehicleImageUrl(value: string | null): boolean {
  try {
    const url = new URL(value || "");
    return (
      url.protocol === "https:" &&
      [
        "cvs-istore.telematicsct.in",
        "assets.telematicsct.in",
        "assets.telematicsct.com",
      ].includes(url.hostname)
    );
  } catch {
    return false;
  }
}

/** Preserve zero coordinates and reject absent, non-finite, or out-of-range native location values. */
export function coordinates(latitude: unknown, longitude: unknown) {
  /** Native coordinates are numbers or nonempty numeric strings, never coerced booleans or containers. */
  function coordinate(value: unknown) {
    return typeof value === "number" ||
      (typeof value === "string" && value.trim())
      ? Number(value)
      : NaN;
  }
  const lat = coordinate(latitude);
  const lng = coordinate(longitude);
  return Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lng) <= 180
    ? { lat, lng }
    : null;
}
