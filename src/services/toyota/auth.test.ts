import { afterEach, describe, expect, it, vi } from "vitest";
import { continueLogin, getSession, logout, startLogin } from "./auth";

afterEach(() => vi.unstubAllGlobals());

describe("authentication transport separation", () => {
  it("retains session CSRF across user-driven auth operations while business writes are disabled", async () => {
    const fetchMock = vi.fn<
      (path: string, options?: RequestInit) => Promise<unknown>
    >(async (path) => ({
      ok: true,
      status: 200,
      json: async () =>
        path === "/api/session"
          ? {
              authenticated: false,
              csrfToken: "session-csrf",
              writesEnabled: false,
            }
          : { complete: false, stage: null, inputs: [], messages: [] },
    }));
    vi.stubGlobal("fetch", fetchMock);
    await getSession();
    await startLogin();
    await continueLogin({ otp: "test-code" });
    await logout();
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      "/api/session",
      "/api/auth/start",
      "/api/auth/continue",
      "/api/auth/logout",
    ]);
    for (const [, options] of fetchMock.mock.calls.slice(1)) {
      expect(options?.headers).toMatchObject({
        "X-CSRF-Token": "session-csrf",
      });
      expect(options?.credentials).toBe("same-origin");
      expect(options?.method).toBe("POST");
    }
  });
  it("keeps retryable auth failures local rather than expiring an existing session", async () => {
    const events = new EventTarget();
    const expired = vi.fn();
    events.addEventListener("toyota-session-expired", expired);
    vi.stubGlobal("window", events);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: false,
        status: 401,
        json: async () => ({
          error: { code: "OTP_INVALID", message: "Invalid code" },
        }),
      })),
    );
    await expect(continueLogin({ otp: "test-code" })).rejects.toMatchObject({
      code: "OTP_INVALID",
      status: 401,
    });
    expect(expired).not.toHaveBeenCalled();
  });
});
