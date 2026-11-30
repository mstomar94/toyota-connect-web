import { X } from "lucide-react";
import type { ReactNode } from "react";

/** Native auto popovers provide light dismissal, Escape, focus restoration, and mutual exclusion. */
export function Popover({
  id,
  title,
  children,
  onOpenChange,
  className = "",
}: {
  id: string;
  title: string;
  children: ReactNode;
  onOpenChange: (open: boolean) => void;
  className?: string;
}) {
  return (
    <div
      id={id}
      popover="auto"
      role="dialog"
      aria-labelledby={`${id}-title`}
      className={`header-popover ${className}`}
      onToggle={(event) => onOpenChange(event.newState === "open")}
    >
      <div className="popover-heading">
        <h2 id={`${id}-title`}>{title}</h2>
        <button
          className="icon-button"
          aria-label={`Close ${title.toLowerCase()}`}
          popoverTarget={id}
          popoverTargetAction="hide"
          autoFocus
        >
          <X size={18} aria-hidden="true" />
        </button>
      </div>
      {children}
    </div>
  );
}
