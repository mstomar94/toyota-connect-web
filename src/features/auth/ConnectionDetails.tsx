import { Info } from "lucide-react";
import type { LiveSession } from "../../services/toyota/contracts";
import { StatusLine } from "../../shared/components/StatusLine";
import { Card } from "../../shared/ui";

/** Informational connection diagnostics contain no client secret or account/token data. */
export function ConnectionDetails({
  session,
}: {
  session: LiveSession | null;
}) {
  return (
    <Card title="Connection">
      <StatusLine label="Mode" value="Live" />
      <StatusLine
        label="App version"
        value={`${session?.source?.version || "5.1.5"} · build ${session?.source?.versionCode || "219"}`}
      />
      <StatusLine label="Sign-in" value="Email or SMS code" />
      <StatusLine
        label="Account"
        value={session?.authenticated ? "Signed in" : "Signed out"}
      />

      {session?.configuration.issues.map((issue) => (
        <div className="notice warning mt" key={issue}>
          <Info size={16} />
          <span>{issue}</span>
        </div>
      ))}
      <p className="fine-print">
        Credentials stay in the local gateway. Restarting it signs you out.
      </p>
    </Card>
  );
}
