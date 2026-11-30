import { Info, RefreshCw, TriangleAlert, X } from "lucide-react";
import type { ApplicationState } from "./use-application-state";

/** Keep session notices and gateway retries available on both sides of the authentication boundary. */
export function ApplicationNotices({ state }: { state: ApplicationState }) {
  return (
    <>
      {state.message && (
        <div className="notice" role="status">
          <Info size={17} />
          <span className="grow">{state.message}</span>
          <button
            className="icon-button"
            aria-label="Dismiss message"
            onClick={state.dismissMessage}
          >
            <X size={15} />
          </button>
        </div>
      )}
      {state.connectionError && (
        <div className="notice warning" role="alert">
          <TriangleAlert size={18} />
          <span className="grow">{state.connectionError}</span>
          <button className="text-button" onClick={state.retryConnection}>
            Retry gateway <RefreshCw size={14} />
          </button>
        </div>
      )}
    </>
  );
}
