import { LogOut } from "lucide-react";
import type { LiveSession } from "../../services/toyota/contracts";
import { ResourcePanel } from "../../shared/components/ResourcePanel";
import { StatusLine } from "../../shared/components/StatusLine";
import type { PortalProps } from "../../shared/types";
import { Card } from "../../shared/ui";
import { ConnectionDetails } from "../auth/ConnectionDetails";
import { CollectionPage } from "../catalog/CollectionPage";

/** Account reads and explicit session sign-out remain available while business writes stay disabled. */
export function AccountPage({
  vehicle,
  catalog,
  session,
  onSignOut,
}: PortalProps & {
  session: LiveSession | null;
  onSignOut: () => Promise<void>;
}) {
  const props = { vehicle, catalog };
  return (
    <>
      <div className="two-column">
        <ResourcePanel {...props} id="account" />
        <Card title="Session">
          <StatusLine label="Status" value="Signed in" />
          <StatusLine
            label="Token expiry"
            value={
              session?.expiresAt
                ? new Date(session.expiresAt).toLocaleString()
                : "Not provided"
            }
          />

          <button className="button secondary full mt" onClick={onSignOut}>
            <LogOut size={16} />
            Sign out
          </button>
        </Card>
      </div>
      <CollectionPage
        {...props}
        items={["notification-preferences"]}
        writeIds={["account-update"]}
      />
      <ConnectionDetails session={session} />
    </>
  );
}
