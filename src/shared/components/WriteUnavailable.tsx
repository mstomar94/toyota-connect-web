import { LockKeyhole } from "lucide-react";
import type { OperationInfo } from "../../services/toyota/contracts";

/** All vehicle writes remain disabled at both UI and gateway boundaries while native requirements are unresolved. */
export function WriteUnavailable({ operation }: { operation?: OperationInfo }) {
  return (
    <div className="notice warning">
      <LockKeyhole size={18} />
      <span>
        <strong>{operation?.label || "Action unavailable"}</strong>
      </span>
    </div>
  );
}
