import { CircleHelp } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";
import type { LiveSession } from "../../services/toyota/contracts";
import { LocalArtwork } from "../../shared/components/LocalArtwork";
import { Dialog } from "../../shared/ui";
import { ConnectPanel } from "./ConnectPanel";
import { ConnectionDetails } from "./ConnectionDetails";

/** Standalone entry screen keeps authentication and diagnostics available without mounting account navigation. */
export function LoginPage({
  session,
  onSignedIn,
  gatewayError,
  children,
}: {
  session: LiveSession | null;
  onSignedIn: () => Promise<void>;
  gatewayError: boolean;
  children: ReactNode;
}) {
  const [connectionOpen, setConnectionOpen] = useState(false);
  return (
    <div className="login-page live-app">
      <header className="login-header">
        <div className="brand" aria-label="Toyota i-Connect">
          <LocalArtwork
            src="/assets/toyota-logo.webp"
            fallback="/assets/brand-mark.svg"
            alt="Toyota"
          />
          <span>
            i-Connect<small>YOUR WORLD. CONNECTED.</small>
          </span>
        </div>
        <button
          className="text-button login-help"
          onClick={() => setConnectionOpen(true)}
        >
          <CircleHelp size={17} aria-hidden="true" />
          Connection details
        </button>
      </header>
      <main id="main-content" className="login-main">
        {children}
        <ConnectPanel
          session={session}
          onSignedIn={onSignedIn}
          gatewayError={gatewayError}
        />
      </main>
      <footer className="login-footer">Your world. Connected.</footer>
      {connectionOpen && (
        <Dialog
          title="About this connection"
          onClose={() => setConnectionOpen(false)}
        >
          <ConnectionDetails session={session} />
        </Dialog>
      )}
    </div>
  );
}
