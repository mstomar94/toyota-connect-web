import { BatteryCharging } from "lucide-react";
import { useState } from "react";
import { ResourcePanel } from "../../shared/components/ResourcePanel";
import { operationLabel } from "../../shared/format";
import type { Page, PortalProps } from "../../shared/types";
import { Card, Empty } from "../../shared/ui";

/** Feature families reuse the operation catalog while preserving their selected vehicle across tabs. */
export function CollectionPage({
  items,
  vehicle,
  catalog,
}: PortalProps & { items: string[]; writeIds?: string[] }) {
  const [selected, setSelected] = useState(items[0]);
  const active = items.includes(selected) ? selected : items[0];
  return (
    <>
      <div className="tabs" aria-label="Feature sections">
        {items.map((id) => (
          <button
            key={id}
            aria-pressed={id === active}
            className={id === active ? "selected" : ""}
            onClick={() => setSelected(id)}
          >
            {operationLabel(
              id,
              catalog.find((op) => op.id === id)?.label || id,
            )}
          </button>
        ))}
      </div>
      <ResourcePanel vehicle={vehicle} catalog={catalog} id={active} />
    </>
  );
}

/** Keep catalog-backed feature choices with their feature UI rather than application routing. */
const COLLECTIONS = {
  service: {
    items: [
      "appointments",
      "service-history",
      "ownership-cost",
      "service-expenses",
      "body-expenses",
      "preferred-dealer",
      "dealers",
      "estimate-cities",
      "estimate-fuel-types",
    ],
    writeIds: ["appointment-book"],
  },
  charging: {
    items: ["charge-summary", "charge-history", "charge-schedules"],
    writeIds: ["charge-now", "charge-schedule-create"],
  },
  ownership: {
    items: [
      "subscriptions",
      "warranty",
      "insurance-products",
      "insurance-policy",
      "finance",
      "smiles",
      "smiles-info",
    ],
  },
  explore: { items: ["manual", "videos", "marketing", "surveys", "contacts"] },
  notifications: { items: ["notifications"], writeIds: ["notification-read"] },
} satisfies Partial<Record<Page, { items: string[]; writeIds?: string[] }>>;
type CatalogPageId = keyof typeof COLLECTIONS;

/** Narrow only established catalog routes; feature navigation remains owned by the shell. */
export function isCatalogPage(page: Page): page is CatalogPageId {
  return Object.hasOwn(COLLECTIONS, page);
}

/** Catalog routes retain local tabs and explicit EV gating; unsupported actions remain informational. */
export function CatalogPage({
  page,
  ...props
}: PortalProps & { page: CatalogPageId }) {
  if (page === "charging" && !props.vehicle?.electric)
    return (
      <Card>
        <Empty
          icon={BatteryCharging}
          title="Charging is not available."
          text="Select an electric vehicle."
        />
      </Card>
    );
  return <CollectionPage {...props} {...COLLECTIONS[page]} />;
}
