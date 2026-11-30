import type { FormEvent } from "react";
import { useState } from "react";
import { continueLogin, startLogin } from "../../services/toyota/auth";
import type { AuthChallenge } from "../../services/toyota/contracts";
import { ApiError } from "../../services/toyota/transport";

/** Own the user-driven authentication challenge and retry state; credentials never enter application state or persistence. */
export function useLogin(onSignedIn: () => Promise<void>) {
  const [challenge, setChallenge] = useState<AuthChallenge | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [step, setStep] = useState(0);
  /** Each native-flow step replaces the form; identifiers and OTP DOM values clear immediately after submission. */
  async function proceed(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      let result: AuthChallenge;
      if (event && challenge) {
        const values = Object.fromEntries(
          new FormData(event.currentTarget).entries(),
        ) as Record<string, string>;
        event.currentTarget.reset();
        result = await continueLogin(values);
      } else result = await startLogin();
      if (result.complete) {
        setChallenge(null);
        await onSignedIn();
      } else {
        setChallenge(result);
        setStep((value) => value + 1);
      }
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Toyota sign-in failed.",
      );
      if (
        !(
          cause instanceof ApiError &&
          ["OTP_INVALID", "AUTH_INPUT", "AUTH_RATE_LIMIT"].includes(cause.code)
        )
      )
        setChallenge(null);
    } finally {
      setBusy(false);
    }
  }

  return { challenge, busy, error, step, proceed };
}
