import { ArrowRight, TriangleAlert } from "lucide-react";
import type { LiveSession } from "../../services/toyota/contracts";
import { Loading } from "../../shared/components/ReadState";
import { LocalArtwork } from "../../shared/components/LocalArtwork";
import { Card } from "../../shared/ui";
import { useLogin } from "./use-login";

/** Own the login heading and user-driven form; only actual Toyota callbacks determine the challenge flow. */
export function ConnectPanel({
  session,
  onSignedIn,
  gatewayError,
}: {
  session: LiveSession | null;
  onSignedIn: () => Promise<void>;
  gatewayError: boolean;
}) {
  const { challenge, busy, error, step, proceed } = useLogin(onSignedIn);
  return (
    <div className="live-connect-grid">
      <section className="live-connect-art">
        <span className="vehicle-tag">
          <span className="green-dot" /> YOUR WORLD. CONNECTED.
        </span>
        <p className="connect-art-title">Your Toyota, connected.</p>

        <LocalArtwork
          src="/assets/hycross.webp"
          fallback="/assets/vehicle-illustration.svg"
          alt="Vehicle illustration"
        />
        <span className="connect-art-caption">Vehicle illustration</span>
      </section>
      <Card className="live-login-card">
        <div className="card-heading">
          <div>
            <h1>Sign in to Toyota</h1>
            <p>Use your existing Toyota account.</p>
          </div>
        </div>
        {error && (
          <div className="notice warning" role="alert">
            <TriangleAlert size={18} />
            <span>{error}</span>
          </div>
        )}
        {!session && !gatewayError && (
          <Loading text="Connecting to the local gateway…" />
        )}
        {session && !session.configuration.ready && (
          <div className="notice warning">
            Configure the local gateway to sign in.
          </div>
        )}
        {challenge ? (
          <form key={step} className="form-stack" onSubmit={proceed}>
            {challenge.messages.map((text, index) => (
              <p className="muted" key={index}>
                {text}
              </p>
            ))}
            {challenge.inputs.map((field) => (
              <label
                key={field.name}
                className={
                  field.type === "checkbox" ? "auth-confirm" : undefined
                }
              >
                {field.label}
                {field.type === "choice" ? (
                  <select name={field.name} required disabled={busy}>
                    {field.choices?.map((choice, index) => (
                      <option key={index} value={index}>
                        {choice}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    name={field.name}
                    type={
                      field.type === "checkbox"
                        ? "checkbox"
                        : field.type === "password"
                          ? "password"
                          : "text"
                    }
                    inputMode={field.inputMode}
                    autoComplete={field.autoComplete || "off"}
                    maxLength={field.maxLength || 254}
                    required
                    disabled={busy}
                  />
                )}
              </label>
            ))}
            <button className="button primary full" disabled={busy}>
              {busy ? "Connecting…" : challenge.submitLabel || "Continue"}
              <ArrowRight size={16} />
            </button>
            <button
              type="button"
              className="text-button"
              disabled={busy}
              onClick={() => proceed()}
            >
              Start again
            </button>
          </form>
        ) : (
          <button
            className="button primary full"
            disabled={!session?.configuration.ready || busy || gatewayError}
            onClick={() => proceed()}
          >
            {busy
              ? "Connecting…"
              : error
                ? "Retry Toyota sign-in"
                : "Continue with Toyota"}
            <ArrowRight size={17} />
          </button>
        )}
      </Card>
    </div>
  );
}
