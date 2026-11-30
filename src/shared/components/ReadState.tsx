import { RefreshCw, TriangleAlert } from "lucide-react";
import type { ResourceState } from "../types";

/** Shared loading presentation uses a status region without inventing a completion percentage. */
export function Loading({ text = "Loading…" }: { text?: string }) {
  return (
    <div className="loading-state" role="status">
      <RefreshCw size={18} />
      <span>{text}</span>
    </div>
  );
}

/** Read failures are explicit; retry is always a deliberate user action. */
export function ReadError({
  resource,
}: {
  resource: ResourceState & { reload: () => void };
}) {
  return (
    <div className="notice warning" role="alert">
      <TriangleAlert size={18} />
      <span className="grow">{resource.error}</span>
      <button className="text-button" onClick={resource.reload}>
        Retry <RefreshCw size={14} />
      </button>
    </div>
  );
}
