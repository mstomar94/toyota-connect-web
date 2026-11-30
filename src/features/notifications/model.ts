import { record, textField } from "../../domain/value";
import { payload } from "../../services/toyota/response";

/** Preview fields follow the APK's NotificationHistoryPayload and NotificationHistoryItem; no read-state mutations are inferred. */
export interface NotificationPreviewItem {
  title: string | null;
  message: string | null;
  date: string | null;
  model: string | null;
  read: boolean | null;
}

/** Flatten native vehicle groups in returned order; unfamiliar responses cannot masquerade as an empty inbox. */
export function parseNotifications(value: unknown): NotificationPreviewItem[] {
  const groups = payload(value);
  if (groups === null) return [];
  if (!Array.isArray(groups))
    throw new Error("Toyota returned an unrecognized notification response.");
  return groups.flatMap((value) => {
    const group = record(value);
    if (!Object.hasOwn(group, "notifications"))
      throw new Error("Toyota returned an unrecognized notification group.");
    if (group.notifications === null) return [];
    if (!Array.isArray(group.notifications))
      throw new Error("Toyota returned an invalid notification list.");
    return group.notifications.map((value) => {
      const item = record(value);
      if (!Object.keys(item).length)
        throw new Error("Toyota returned an invalid notification.");
      return {
        title: textField(item.title),
        message: textField(item.message),
        date: textField(item.notificationDate),
        model: textField(group.modelDesc),
        read: typeof item.isRead === "boolean" ? item.isRead : null,
      };
    });
  });
}
