import type { LucideIcon } from "lucide-react";
import {
  BatteryCharging,
  Bell,
  CarFront,
  Gift,
  HeartPulse,
  LayoutDashboard,
  MapPin,
  Route,
  Settings2,
  ShieldCheck,
  Smartphone,
  Wallet,
  Wrench,
} from "lucide-react";
import type { Page } from "../shared/types";

/** Route descriptions explain the information on each page without implying real-time telemetry. */
export const PAGE_DESCRIPTIONS: Record<Page, string> = {
  overview: "Your vehicle at a glance.",
  remote: "Vehicle status and remote features.",
  health: "Readings, alerts and maintenance.",
  location: "Your vehicle’s last known location.",
  trips: "Journeys and driving insights.",
  safety: "Driver profiles, security and roadside assistance.",
  charging: "Charging history and schedules.",
  service: "Appointments, service history and dealers.",
  garage: "Your connected vehicles.",
  ownership: "Subscriptions, warranty, insurance and finance.",
  explore: "Manuals, tutorials and offers.",
  notifications: "Updates for your account and vehicle.",
  settings: "Account and connection settings.",
};

/** Keep established feature-family navigation in the live application. */
export const NAV: {
  id: Page;
  label: string;
  icon: LucideIcon;
  group: "drive" | "own" | "account";
}[] = [
  { id: "overview", label: "Overview", icon: LayoutDashboard, group: "drive" },
  { id: "remote", label: "Remote control", icon: Smartphone, group: "drive" },
  { id: "health", label: "Vehicle health", icon: HeartPulse, group: "drive" },
  { id: "location", label: "Find my car", icon: MapPin, group: "drive" },
  { id: "trips", label: "Trips & insights", icon: Route, group: "drive" },
  {
    id: "safety",
    label: "Safety & security",
    icon: ShieldCheck,
    group: "drive",
  },
  {
    id: "charging",
    label: "EV charging",
    icon: BatteryCharging,
    group: "drive",
  },
  { id: "service", label: "Service & care", icon: Wrench, group: "own" },
  { id: "garage", label: "My garage", icon: CarFront, group: "own" },
  { id: "ownership", label: "Ownership", icon: Wallet, group: "own" },
  { id: "explore", label: "Explore Toyota", icon: Gift, group: "own" },
  { id: "notifications", label: "Notifications", icon: Bell, group: "account" },
  { id: "settings", label: "Settings", icon: Settings2, group: "account" },
];
