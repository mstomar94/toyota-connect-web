import { useEffect, useRef, useState } from "react";
import { operation } from "../services/toyota/operations";
import { ApiError } from "../services/toyota/transport";
import type { ResourceState } from "./types";

/** Abort reads on route/vehicle changes and never expose a previous vehicle's data under a new key. */
export function useResource(
  id: string,
  vin: string | null,
  enabled: boolean,
  parameters: Record<string, string> = {},
) {
  const parametersKey = JSON.stringify(parameters);
  const key = `${id}:${vin || "account"}:${parametersKey}`;
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<ResourceState>({
    key,
    status: "loading",
    data: null,
    error: null,
    code: null,
    fetchedAt: null,
  });
  const sequence = useRef(0);
  useEffect(() => {
    const controller = new AbortController();
    const current = ++sequence.current;
    if (!enabled) {
      setResult({
        key,
        status: "unavailable",
        data: null,
        error: null,
        code: null,
        fetchedAt: null,
      });
      return () => controller.abort();
    }
    setResult({
      key,
      status: "loading",
      data: null,
      error: null,
      code: null,
      fetchedAt: null,
    });
    operation(id, vin, JSON.parse(parametersKey), controller.signal)
      .then((data) => {
        if (controller.signal.aborted || sequence.current !== current) return;
        setResult({
          key,
          status: "ready",
          data,
          error: null,
          code: null,
          fetchedAt: Date.now(),
        });
      })
      .catch((error) => {
        if (controller.signal.aborted || sequence.current !== current) return;
        setResult({
          key,
          status: "error",
          data: null,
          error:
            error instanceof Error
              ? error.message
              : "The Toyota request failed.",
          code: error instanceof ApiError ? error.code : "REQUEST_ERROR",
          fetchedAt: null,
        });
      });
    return () => {
      controller.abort();
    };
  }, [id, vin, enabled, key, parametersKey, revision]);
  const visible: ResourceState =
    result.key === key
      ? result
      : {
          key,
          status: enabled ? "loading" : "unavailable",
          data: null,
          error: null,
          code: null,
          fetchedAt: null,
        };
  return { ...visible, reload: () => setRevision((value) => value + 1) };
}
