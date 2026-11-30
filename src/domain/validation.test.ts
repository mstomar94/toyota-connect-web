import { describe, expect, it } from "vitest";
import { coordinates, isVehicleImageUrl } from "./validation";

describe("native presentation validation", () => {
  it("preserves real zero coordinates and numeric native strings", () => {
    expect(coordinates(0, "0")).toEqual({ lat: 0, lng: 0 });
    expect(coordinates("-90", "180")).toEqual({ lat: -90, lng: 180 });
  });
  it("never substitutes coordinates for absent or invalid location values", () => {
    for (const [lat, lng] of [
      [null, 1],
      [undefined, 1],
      ["", 1],
      ["   ", 1],
      [false, 0],
      [true, 0],
      [[], 0],
      [{}, 0],
      [NaN, 1],
      [1, Infinity],
      [91, 1],
      [1, -181],
      ["bad", 0],
    ])
      expect(coordinates(lat, lng)).toBeNull();
  });
  it("limits images to the exact observed HTTPS asset hosts", () => {
    expect(isVehicleImageUrl("https://assets.telematicsct.in/car.png")).toBe(
      true,
    );
    expect(
      isVehicleImageUrl("https://cvs-istore.telematicsct.in/car.png"),
    ).toBe(true);
    for (const value of [
      null,
      "/car.png",
      "http://assets.telematicsct.in/car.png",
      "https://assets.telematicsct.in.attacker.invalid/car.png",
      "https://assets.telematicsct.in@attacker.invalid/car.png",
    ])
      expect(isVehicleImageUrl(value)).toBe(false);
  });
});
