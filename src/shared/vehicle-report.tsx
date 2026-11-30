import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { ReactNode } from "react";
import type { VehicleReportTimes } from "../domain/readings";

/** Only freshness metadata is shared; feature payloads and requests remain with their consumers. */
interface VehicleReport extends VehicleReportTimes {
  vin: string;
  loading: boolean;
  failed: boolean;
}
const ReportContext = createContext<VehicleReport | null>(null);
const PublishContext = createContext<((report: VehicleReport) => void) | null>(
  null,
);

/** Scope header freshness to the selected vehicle without remounting feature tabs or creating another read consumer. */
export function VehicleReportProvider({
  vin,
  children,
}: {
  vin: string | null;
  children: ReactNode;
}) {
  const [report, setReport] = useState<VehicleReport | null>(null);
  const activeVin = useRef(vin);
  useLayoutEffect(() => {
    activeVin.current = vin;
    setReport(null);
  }, [vin]);
  const publish = useCallback((next: VehicleReport) => {
    if (next.vin !== activeVin.current) return;
    setReport((previous) =>
      previous &&
      previous.vin === next.vin &&
      previous.statusReportedAt === next.statusReportedAt &&
      previous.telemetryReportedAt === next.telemetryReportedAt &&
      previous.loading === next.loading &&
      previous.failed === next.failed
        ? previous
        : next,
    );
  }, []);
  return (
    <PublishContext.Provider value={publish}>
      <ReportContext.Provider value={report?.vin === vin ? report : null}>
        {children}
      </ReportContext.Provider>
    </PublishContext.Provider>
  );
}

/** Publish dates from existing feature reads; a stale vehicle can never update the selected vehicle's header. */
export function usePublishVehicleReport(
  vin: string,
  times: VehicleReportTimes,
  loading: boolean,
  failed: boolean,
) {
  const publish = useContext(PublishContext);
  const { statusReportedAt, telemetryReportedAt } = times;
  useEffect(() => {
    publish?.({ vin, statusReportedAt, telemetryReportedAt, loading, failed });
  }, [vin, statusReportedAt, telemetryReportedAt, loading, failed, publish]);
}

/** Header subscribers receive metadata only, with no global account/vehicle payload cache. */
export function useVehicleReport() {
  return useContext(ReportContext);
}
