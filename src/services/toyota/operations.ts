import type { OperationInfo } from "./contracts";
import { request } from "./transport";

/** Discover only allowlisted, evidence-backed operations offered by the local gateway. */
export function getCatalog(signal?: AbortSignal): Promise<OperationInfo[]> {
  return request("/api/catalog", { signal });
}

/** Execute an operation by id; callers cannot choose upstream URLs, headers, or credentials. */
export function operation(
  id: string,
  vin: string | null,
  parameters: Record<string, string> = {},
  signal?: AbortSignal,
  confirmation?: string,
): Promise<unknown> {
  return request(`/api/operations/${encodeURIComponent(id)}`, {
    method: "POST",
    body: { vin, parameters, confirmation },
    signal,
  });
}
