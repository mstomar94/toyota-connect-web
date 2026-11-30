import { Bell } from "lucide-react";
import { canReadAutomatically } from "../../domain/capabilities";
import { reportTimestamp } from "../../domain/time";
import type { OperationInfo } from "../../services/toyota/contracts";
import { Loading, ReadError } from "../../shared/components/ReadState";
import { Empty } from "../../shared/ui";
import { useResource } from "../../shared/use-resource";
import { parseNotifications } from "./model";

/** Mount only inside the open popover: one account-level live read, explicit retry, and no mark-as-read operation. */
export function NotificationsPreview({
  catalog,
}: {
  catalog: OperationInfo[];
}) {
  const readable = canReadAutomatically(
    catalog.find((operation) => operation.id === "notifications"),
    false,
  );
  const resource = useResource("notifications", null, readable);
  let items: ReturnType<typeof parseNotifications> = [];
  let problem: string | null = null;
  if (resource.status === "ready") {
    try {
      items = parseNotifications(resource.data);
    } catch (error) {
      problem =
        error instanceof Error
          ? error.message
          : "Notifications are unavailable.";
    }
  }
  return (
    <div className="notification-preview">
      {!readable && <Empty icon={Bell} title="Notifications unavailable" />}
      {readable && resource.status === "loading" && (
        <Loading text="Loading notifications…" />
      )}
      {resource.status === "error" && <ReadError resource={resource} />}
      {problem && (
        <p className="notice warning" role="alert">
          {problem}
        </p>
      )}
      {resource.status === "ready" &&
        !problem &&
        (items.length ? (
          <>
            <ul aria-label="Notification preview">
              {items.slice(0, 5).map((item, index) => {
                const timestamp = reportTimestamp(item.date);
                return (
                  <li
                    key={index}
                    className={item.read === false ? "is-unread" : undefined}
                  >
                    <Bell size={17} aria-hidden="true" />
                    <div>
                      <strong>{item.title || "Notification"}</strong>
                      {item.message && <p>{item.message}</p>}
                      <small>
                        {item.read === false && <span>Unread</span>}
                        {item.model && <span>{item.model}</span>}
                        {timestamp ? (
                          <time dateTime={timestamp}>
                            {new Date(timestamp).toLocaleString()}
                          </time>
                        ) : (
                          item.date && <span>{item.date}</span>
                        )}
                      </small>
                    </div>
                  </li>
                );
              })}
            </ul>
            {items.length > 5 && (
              <p className="preview-count">Showing 5 of {items.length}</p>
            )}
          </>
        ) : (
          <Empty icon={Bell} title="No notifications" />
        ))}
    </div>
  );
}
