import {
  CarFront,
  Fan,
  LockKeyhole,
  Power,
  SlidersHorizontal,
  TriangleAlert,
} from "lucide-react";
import { remoteCapabilities } from "../../domain/capabilities";
import { ResourcePanel } from "../../shared/components/ResourcePanel";
import { VehicleImage } from "../../shared/components/VehicleImage";
import type { PortalProps } from "../../shared/types";
import { Card } from "../../shared/ui";

/** Supported control identities come from live capabilities; no local state is changed by control tiles. */
export function RemotePage(props: PortalProps) {
  const v = props.vehicle;
  if (!v) return null;
  const supported = remoteCapabilities(v);
  const controls = [
    {
      icon: LockKeyhole,
      label: "Lock / unlock",
      supported: supported.lock,
    },
    {
      icon: Power,
      label: "Start / stop",
      supported: supported.engine,
    },
    { icon: Fan, label: "Climate", supported: supported.climate },
    {
      icon: TriangleAlert,
      label: "Hazard lights",
      supported: supported.hazard,
    },
    {
      icon: SlidersHorizontal,
      label: "Close windows",
      supported: supported.windows,
    },
    {
      icon: CarFront,
      label: "Trunk control",
      supported: supported.trunk,
    },
  ];
  return (
    <>
      <div className="two-column">
        <Card title="Remote controls">
          <div className="remote-image">
            <VehicleImage vehicle={v} />
          </div>
          <div className="remote-grid">
            {controls.map(({ icon: Icon, label, supported }) => (
              <button
                className="quick-action"
                disabled
                key={label}
                title={
                  supported
                    ? "Controls are disabled."
                    : "Not supported by this vehicle."
                }
              >
                <span>
                  <Icon size={24} />
                </span>
                <strong>{label}</strong>
                {!supported && <small>Not supported</small>}
              </button>
            ))}
          </div>
        </Card>
        <div>
          <ResourcePanel {...props} id="engine-status" />
          <ResourcePanel {...props} id="climate-settings" />
        </div>
      </div>
      {supported.climateSchedules === true && (
        <ResourcePanel {...props} id="climate-schedules" />
      )}
    </>
  );
}
