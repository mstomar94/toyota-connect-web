import { record, textField } from "../../domain/value";
import { payload } from "../../services/toyota/response";

export type RuleId =
  | "speed"
  | "geoFence"
  | "seatBelt"
  | "ignition"
  | "driveDuration"
  | "driveDistance"
  | "curfew";
export interface SafetyRule {
  id: RuleId;
  label: string;
  capable: boolean | null;
  enabled: boolean | null;
  details: { label: string; value: string }[];
}
export interface GuestProfile {
  key: string;
  name: string;
  active: boolean | null;
  rules: SafetyRule[];
}

/** Keep absent or malformed booleans distinct from explicitly disabled settings. */
function optionalBoolean(value: unknown): boolean | null {
  return typeof value === "boolean" ? value : null;
}

/** Preserve backend units and genuine zero values without coercing null or objects. */
function settingText(value: unknown, unit?: unknown): string | null {
  const text =
    typeof value === "number" && Number.isFinite(value)
      ? String(value)
      : textField(value);
  return text === null
    ? null
    : `${text}${textField(unit) ? ` ${textField(unit)}` : ""}`;
}

/** Describe recovered guest-driver settings without inferring whether protection is active. */
export function parseGuestProfiles(value: unknown): GuestProfile[] {
  const data = payload(value);
  const settings =
    Array.isArray(data) && data.length === 0 ? data : record(data).settings;
  if (!Array.isArray(settings))
    throw new Error("Toyota returned an unrecognized driver-profile response.");
  return settings.map((item, index) => {
    const profile = record(item);
    if (!Object.keys(profile).length)
      throw new Error("Toyota returned an invalid driver profile.");
    const definitions: { id: RuleId; label: string }[] = [
      { id: "speed", label: "Speed limit" },
      { id: "geoFence", label: "Driving area" },
      { id: "driveDistance", label: "Driving distance" },
      { id: "curfew", label: "Curfew" },
      { id: "driveDuration", label: "Driving duration" },
      { id: "seatBelt", label: "Seat belt alert" },
      { id: "ignition", label: "Ignition alert" },
    ];
    return {
      key: textField(profile.profileId) || `profile-${index}`,
      name: textField(profile.name) || `Driver ${index + 1}`,
      active: optionalBoolean(profile.active),
      rules: definitions.map(({ id, label }) => {
        const rule = record(profile[id]);
        const fields = [
          { label: "Maximum", value: settingText(rule.max, rule.unit) },
          { label: "Minimum", value: settingText(rule.min, rule.unit) },
          { label: "Threshold", value: settingText(rule.threshold, rule.unit) },
          { label: "Starts", value: settingText(rule.startTime) },
          { label: "Ends", value: settingText(rule.endTime) },
          { label: "Reset day", value: settingText(rule.resetDay) },
          { label: "Reset time", value: settingText(rule.resetTime) },
        ];
        return {
          id,
          label,
          capable: optionalBoolean(rule.capable),
          enabled: optionalBoolean(rule.enabled),
          details: fields.filter(
            (field): field is { label: string; value: string } =>
              field.value !== null,
          ),
        };
      }),
    };
  });
}

/** Capability takes precedence; an absent enabled flag is never presented as off. */
export function ruleStatus(rule: SafetyRule): string {
  if (rule.capable === false) return "Not supported";
  return rule.enabled === true
    ? "On"
    : rule.enabled === false
      ? "Off"
      : "Not provided";
}

/** A profile being inactive is independent of its individual configured rules. */
export function profileStatus(active: boolean | null): string {
  return active === true
    ? "Active"
    : active === false
      ? "Inactive"
      : "Status unavailable";
}
