import { describe, expect, it } from "vitest";
import { parseGuestProfiles, profileStatus, ruleStatus } from "./model";

describe("live guest-driver presentation", () => {
  it("keeps inactive profiles separate from saved enabled rules and unsupported capabilities", () => {
    const [profile] = parseGuestProfiles({
      payload: {
        settings: [
          {
            name: "Test driver",
            active: false,
            speed: {
              capable: true,
              enabled: true,
              min: "0",
              max: "80",
              unit: "km/h",
            },
            driveDistance: {
              capable: false,
              enabled: true,
              threshold: 0,
              unit: "km",
            },
          },
        ],
      },
    });
    expect(profileStatus(profile.active)).toBe("Inactive");
    expect(ruleStatus(profile.rules[0])).toBe("On");
    expect(profile.rules[0].details).toEqual([
      { label: "Maximum", value: "80 km/h" },
      { label: "Minimum", value: "0 km/h" },
    ]);
    expect(ruleStatus(profile.rules[2])).toBe("Not supported");
    expect(profile.rules[2].details).toEqual([
      { label: "Threshold", value: "0 km" },
    ]);
  });
  it("never presents missing or malformed flags as off", () => {
    const [profile] = parseGuestProfiles({
      payload: {
        settings: [{ active: null, speed: { enabled: "false", max: null } }],
      },
    });
    expect(profileStatus(profile.active)).toBe("Status unavailable");
    expect(ruleStatus(profile.rules[0])).toBe("Not provided");
    expect(profile.rules[0].details).toEqual([]);
  });
  it("distinguishes empty profiles from unexpected response shapes", () => {
    expect(parseGuestProfiles({ payload: { settings: [] } })).toEqual([]);
    expect(parseGuestProfiles({ payload: [] })).toEqual([]);
    expect(() => parseGuestProfiles({ payload: {} })).toThrow(/unrecognized/);
    expect(() => parseGuestProfiles({ payload: { settings: [null] } })).toThrow(
      /invalid/,
    );
  });
  it("uses returned time and reset fields without inventing missing configuration", () => {
    const [profile] = parseGuestProfiles({
      payload: {
        settings: [
          {
            curfew: {
              capable: true,
              enabled: false,
              startTime: "22:00",
              endTime: "06:00",
              days: null,
            },
            driveDuration: {
              enabled: true,
              threshold: 0,
              unit: "min",
              resetDay: "Monday",
              resetTime: "00:00",
            },
          },
        ],
      },
    });
    expect(ruleStatus(profile.rules[3])).toBe("Off");
    expect(profile.rules[3].details).toEqual([
      { label: "Starts", value: "22:00" },
      { label: "Ends", value: "06:00" },
    ]);
    expect(profile.rules[4].details[0].value).toBe("0 min");
  });
});
