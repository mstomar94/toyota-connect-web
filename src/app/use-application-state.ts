import { useEffect, useMemo, useState } from "react";
import { getSession, logout } from "../services/toyota/auth";
import type { LiveSession, OperationInfo } from "../services/toyota/contracts";
import { getCatalog } from "../services/toyota/operations";
import { parseVehicles } from "../services/toyota/vehicle-adapter";
import { useResource } from "../shared/use-resource";

/** Own only shared session, catalog, garage, and selected vehicle state; tokens stay in the gateway. */
export function useApplicationState() {
  const [session, setSession] = useState<LiveSession | null>(null);

  const [catalog, setCatalog] = useState<OperationInfo[]>([]);

  const [connectionError, setConnectionError] = useState("");

  const [selectedVin, setSelectedVin] = useState("");

  const [message, setMessage] = useState("");

  const [revision, setRevision] = useState(0);

  const authenticated = session?.authenticated === true;

  const garage = useResource("garage", null, authenticated);

  const parsedGarage = useMemo(() => {
    if (!authenticated || garage.status !== "ready")
      return { vehicles: [], error: null };
    try {
      return { vehicles: parseVehicles(garage.data), error: null };
    } catch (error) {
      return {
        vehicles: [],
        error:
          error instanceof Error
            ? error.message
            : "Vehicle list format is unsupported.",
      };
    }
  }, [authenticated, garage.status, garage.data]);

  const vehicle =
    parsedGarage.vehicles.find((v) => v.vin === selectedVin) ||
    parsedGarage.vehicles[0] ||
    null;

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    // Remove only this application's obsolete synthetic state during the live-only migration.
    try {
      localStorage.removeItem("toyota-connect-web:v1");
    } catch {
      /* Browser storage is optional. */
    }
    Promise.all([getSession(controller.signal), getCatalog(controller.signal)])
      .then(([next, operations]) => {
        if (active) {
          setSession(next);
          setCatalog(operations);
          setConnectionError("");
        }
      })
      .catch((error) => {
        if (active && !controller.signal.aborted)
          setConnectionError(
            error instanceof Error
              ? error.message
              : "Gateway connection failed.",
          );
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [revision]);

  /** Refresh public session state after the server completes a user-driven authentication journey. */
  async function signedIn() {
    const next = await getSession();
    setSession(next);
    setSelectedVin("");
    setConnectionError("");
  }

  /** Local credential clearing is reported separately from provider token revocation. */
  async function signOut() {
    setSession((previous) =>
      previous
        ? { ...previous, authenticated: false, profile: null, expiresAt: null }
        : null,
    );
    setSelectedVin("");
    try {
      const result = await logout();
      setMessage(
        result.providerRevoked
          ? "Signed out. Toyota token revocation confirmed."
          : "Signed out locally. Provider token revocation was not confirmed.",
      );
      setSession(await getSession());
    } catch (error) {
      setConnectionError(
        `The local account view is closed. Gateway sign-out could not be confirmed${error instanceof Error ? `: ${error.message}` : "."}`,
      );
    }
  }
  useEffect(() => {
    /** Close account views immediately when the transport reports an expired session. */
    const expired = () => {
      setSession((previous) =>
        previous ? { ...previous, authenticated: false, profile: null } : null,
      );
      setSelectedVin("");
      setMessage("Your Toyota session expired. Sign in again.");
    };
    window.addEventListener("toyota-session-expired", expired);
    return () => window.removeEventListener("toyota-session-expired", expired);
  }, []);
  return {
    session,
    catalog,
    authenticated,
    garage,
    parsedGarage,
    vehicle,
    selectedVin,
    setSelectedVin,
    connectionError,
    message,
    signedIn,
    signOut,
    retryConnection: () => setRevision((n) => n + 1),
    dismissMessage: () => setMessage(""),
  };
}
/** Application consumers share state explicitly, without introducing a global context store. */
export type ApplicationState = ReturnType<typeof useApplicationState>;
