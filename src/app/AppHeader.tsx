import {
  ArrowRight,
  Bell,
  ChevronDown,
  ChevronRight,
  LockKeyhole,
  LogOut,
  Menu,
  Settings,
  Users,
} from "lucide-react";
import { useState } from "react";
import { NotificationsPreview } from "../features/notifications/NotificationsPreview";
import type { LiveSession, OperationInfo } from "../services/toyota/contracts";
import { Popover } from "../shared/components/Popover";
import { VehicleReportTime } from "../shared/components/VehicleReportTime";
import type { Page } from "../shared/types";
import { NAV } from "./navigation";

/** Shell-local popovers mount live reads only while open; route-keyed composition dismisses them on navigation. */
export function AppHeader({
  page,
  session,
  catalog,
  hasVehicle,
  onNavigate,
  onOpenNavigation,
  onSignOut,
}: {
  page: Page;
  session: LiveSession | null;
  catalog: OperationInfo[];
  hasVehicle: boolean;
  onNavigate: (page: Page) => void;
  onOpenNavigation: () => void;
  onSignOut: () => Promise<void>;
}) {
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const name = session?.profile?.name || "Your account";
  return (
    <header className="app-header">
      <div className="topbar">
        <div className="topbar-left">
          <button
            className="icon-button mobile-menu"
            aria-label="Open navigation"
            onClick={onOpenNavigation}
          >
            <Menu size={22} />
          </button>
          <strong className="topbar-brand">Toyota i-Connect</strong>
        </div>
        <div className="topbar-actions">
          <span
            className="access-indicator"
            title="Vehicle and account changes are disabled."
          >
            <LockKeyhole size={13} aria-hidden="true" />
            <span>Read-only</span>
          </span>
          <button
            className="icon-button"
            aria-label="Notifications"
            aria-haspopup="dialog"
            aria-expanded={notificationsOpen}
            aria-controls="notifications-popover"
            popoverTarget="notifications-popover"
          >
            <Bell size={20} />
          </button>
          <span className="topbar-divider" />
          <button
            className="profile-button"
            aria-label="Profile"
            aria-haspopup="dialog"
            aria-expanded={profileOpen}
            aria-controls="profile-popover"
            popoverTarget="profile-popover"
          >
            <span className="avatar" aria-hidden="true">
              {session?.profile?.name?.[0] || <Users size={17} />}
            </span>
            <span>{name}</span>
            <ChevronDown size={14} />
          </button>
        </div>
      </div>
      <div className="app-subheader">
        <nav aria-label="Breadcrumb">
          <ol>
            <li>
              <a href="#overview" onClick={() => onNavigate("overview")}>
                Toyota i-Connect
              </a>
            </li>
            <li aria-hidden="true">
              <ChevronRight size={13} />
            </li>
            <li>
              <span aria-current="page">
                {NAV.find((item) => item.id === page)?.label}
              </span>
            </li>
          </ol>
        </nav>
        {hasVehicle && <VehicleReportTime />}
      </div>
      <Popover
        id="notifications-popover"
        title="Notifications"
        onOpenChange={setNotificationsOpen}
      >
        {notificationsOpen && <NotificationsPreview catalog={catalog} />}
        <button
          className="popover-footer"
          popoverTarget="notifications-popover"
          popoverTargetAction="hide"
          onClick={() => onNavigate("notifications")}
        >
          View all notifications <ArrowRight size={16} />
        </button>
      </Popover>
      <Popover
        id="profile-popover"
        title="Your account"
        className="profile-popover"
        onOpenChange={setProfileOpen}
      >
        <div className="popover-identity">
          <span className="avatar" aria-hidden="true">
            {session?.profile?.name?.[0] || <Users size={18} />}
          </span>
          <div>
            <strong>{name}</strong>
            {session?.profile?.email && <span>{session.profile.email}</span>}
          </div>
        </div>
        <div className="popover-links">
          <button
            popoverTarget="profile-popover"
            popoverTargetAction="hide"
            onClick={() => onNavigate("settings")}
          >
            <Settings size={17} /> Account & settings <ChevronRight size={15} />
          </button>
          <button
            className="sign-out-link"
            popoverTarget="profile-popover"
            popoverTargetAction="hide"
            onClick={onSignOut}
          >
            <LogOut size={17} /> Sign out
          </button>
        </div>
      </Popover>
    </header>
  );
}
