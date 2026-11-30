import { ArrowRight, LockKeyhole, RefreshCw } from "lucide-react";
import type { ReactNode } from "react";
import { useState } from "react";
import { canReadOperation } from "../../domain/capabilities";
import { payload } from "../../services/toyota/response";
import { operationLabel, parameterLabel } from "../format";
import type { PortalProps } from "../types";
import { Card, Empty } from "../ui";
import { useResource } from "../use-resource";
import { DataView } from "./DataView";
import { Loading, ReadError } from "./ReadState";

/** Read operation forms accept only declared parameters; host, path templates and credentials remain server-owned. */
export function ResourcePanel(
  props: PortalProps & { id: string; render?: (value: unknown) => ReactNode },
) {
  return (
    <ScopedResourcePanel
      key={`${props.id}:${props.vehicle?.vin || "account"}`}
      {...props}
    />
  );
}

/** A remount scopes all form submissions to the exact operation and vehicle. */
function ScopedResourcePanel({
  id,
  vehicle,
  catalog,
  render,
}: PortalProps & { id: string; render?: (value: unknown) => ReactNode }) {
  const meta = catalog.find((item) => item.id === id);
  const [parameters, setParameters] = useState<Record<string, string>>({});
  const [submitted, setSubmitted] = useState(false);
  const hasParameters = Boolean(meta?.parameters.length);
  const readable = canReadOperation(meta, Boolean(vehicle));
  const enabled = Boolean(readable && (!hasParameters || submitted));
  const resource = useResource(id, vehicle?.vin || null, enabled, parameters);
  return (
    <Card
      title={operationLabel(id, meta?.label || "Service")}
      action={
        enabled && (
          <button
            className="icon-button"
            aria-label={`Refresh ${operationLabel(id, meta?.label || id)}`}
            disabled={resource.status === "loading"}
            onClick={resource.reload}
          >
            <RefreshCw size={16} />
          </button>
        )
      }
    >
      {!meta?.supported || meta.write ? (
        <Empty icon={LockKeyhole} title="This service is unavailable." />
      ) : (
        <>
          {hasParameters && (
            <form
              className="form-stack operation-form"
              onSubmit={(event) => {
                event.preventDefault();
                setParameters(
                  Object.fromEntries(
                    new FormData(event.currentTarget).entries(),
                  ) as Record<string, string>,
                );
                setSubmitted(true);
                resource.reload();
              }}
            >
              {meta.parameters.map((parameter) => (
                <label key={parameter.name}>
                  {parameterLabel(parameter.name)}
                  <input
                    name={parameter.name}
                    maxLength={512}
                    required={parameter.required}
                  />
                </label>
              ))}
              <button className="button secondary" type="submit">
                Show details <ArrowRight size={15} />
              </button>
            </form>
          )}
          {meta.requiresVehicle && !vehicle ? (
            <p className="muted">Select a vehicle.</p>
          ) : (
            enabled && (
              <>
                {resource.status === "loading" && <Loading />}
                {resource.status === "error" && (
                  <ReadError resource={resource} />
                )}
                {resource.status === "ready" &&
                  (render ? (
                    render(resource.data)
                  ) : (
                    <DataView value={payload(resource.data)} />
                  ))}
              </>
            )
          )}
        </>
      )}
    </Card>
  );
}
