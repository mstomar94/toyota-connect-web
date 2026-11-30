import type { AuthChallenge, LiveSession } from "./contracts";
import { request, setCsrfToken } from "./transport";

/** Fetch the HttpOnly-cookie session summary and retain only its anti-CSRF token in memory. */
export async function getSession(signal?: AbortSignal): Promise<LiveSession> {
  const session = await request<LiveSession>("/api/session", { signal });
  setCsrfToken(session.csrfToken);
  return session;
}

/** Begin the recovered Toyota authentication journey; called only by the user's sign-in action. */
export function startLogin(): Promise<AuthChallenge> {
  return request("/api/auth/start", { method: "POST", body: {} });
}

/** Send answers from the local login interface; authentication values are never persisted. */
export function continueLogin(
  values: Record<string, string>,
): Promise<AuthChallenge> {
  return request("/api/auth/continue", { method: "POST", body: { values } });
}

/** Clear the gateway session and invoke only the verified logout contract. */
export function logout(): Promise<{
  localSessionCleared: boolean;
  providerRevoked: boolean;
}> {
  return request("/api/auth/logout", { method: "POST", body: {} });
}
