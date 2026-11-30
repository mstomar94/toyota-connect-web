import { describe, it, expect, vi } from "vitest";
import { once } from "node:events";
import { GatewayError, SessionStore, ensureToken } from "./session.mjs";
import { ToyotaAuth, accountClaims, tokenSet } from "./auth.mjs";
import { buildOperation, executeOperation } from "./operations.mjs";
import { upstreamJson, redact } from "./upstream.mjs";
import { createGateway } from "./server.mjs";

/** Synthetic test identities never come from a real Toyota account or the APK's credential config. */
function fixture() {
  const store = new SessionStore();
  const session = store.create();
  session.guid = "test-subject";
  session.tokens = {
    accessToken: "test-access",
    refreshToken: "test-refresh",
    expiresAt: Date.now() + 3600_000,
  };
  session.vehicles.set("TESTVIN0000000001", {
    vin: "TESTVIN0000000001",
    brand: "T",
    generation: "17CYPLUS",
    evVehicle: false,
    features: { trips: 1, tripsLite: 0 },
  });
  session.vehicles.set("TESTVIN0000000002", {
    vin: "TESTVIN0000000002",
    brand: "T",
    generation: "24CY",
    evVehicle: true,
    features: { trips: 0, tripsLite: 1 },
  });
  const config = {
    ready: true,
    issues: [],
    api: {
      apiKey: "test-api-key",
      staticHeaders: {
        "X-APPBRAND": "T",
        "X-APPVERSION": "5.1.5",
        "X-CHANNEL": "ONEAPP",
      },
    },
    auth: {
      provider: "auth0",
      clientId: "test-client",
      scope: "openid profile email phone offline_access",
      audience: "oneapp",
      passwordlessStartUrl:
        "https://login.toyotaidentity.in/passwordless/start",
      tokenUrl: "https://login.toyotaidentity.in/oauth/token",
      revokeUrl: "https://login.toyotaidentity.in/oauth/revoke",
      headers: {},
    },
    origins: new Set(["http://127.0.0.1:5173"]),
    writesEnabled: false,
  };
  return { store, session, config };
}

/** Exercise the real gateway boundary on an ephemeral loopback port with synthetic credentials and stubbed Toyota calls. */
async function withGateway(options, run) {
  const { config } = fixture();
  const server = createGateway(config, options);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    await run(`http://127.0.0.1:${server.address().port}`);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

describe("memory-only session lifecycle", () => {
  it("does not share an old account refresh promise with a replacement account", async () => {
    const { session, store } = fixture();
    session.tokens.expiresAt = 0;
    let releaseA;
    let releaseB;
    const old = ensureToken(
      session,
      () =>
        new Promise((resolve) => {
          releaseA = resolve;
        }),
    ).catch((error) => error);
    await Promise.resolve();
    store.clear(session);
    session.guid = "account-b";
    session.tokens = {
      accessToken: "b-old",
      refreshToken: "b-refresh",
      expiresAt: 0,
    };
    const refreshB = vi.fn(
      () =>
        new Promise((resolve) => {
          releaseB = resolve;
        }),
    );
    const fresh = ensureToken(session, refreshB);
    await Promise.resolve();
    releaseA({ accessToken: "a-new", expiresAt: Date.now() + 3600_000 });
    expect((await old).code).toBe("SESSION_CHANGED");
    expect(session.refreshing).not.toBeNull();
    releaseB({ accessToken: "b-new", expiresAt: Date.now() + 3600_000 });
    expect(await fresh).toBe("b-new");
    expect(refreshB).toHaveBeenCalledTimes(1);
  });
  it("serializes concurrent refresh and returns the same rotated token", async () => {
    const { session } = fixture();
    session.tokens.expiresAt = 0;
    const refresh = vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return {
        accessToken: "new",
        refreshToken: "rotated",
        expiresAt: Date.now() + 3600_000,
      };
    });
    expect(
      await Promise.all(
        Array.from({ length: 8 }, () => ensureToken(session, refresh)),
      ),
    ).toEqual(Array(8).fill("new"));
    expect(refresh).toHaveBeenCalledTimes(1);
  });
  it("does not resurrect authentication after logout during a refresh", async () => {
    const { store, session } = fixture();
    session.tokens.expiresAt = 0;
    let resolveRefresh;
    const pending = ensureToken(
      session,
      () =>
        new Promise((resolve) => {
          resolveRefresh = resolve;
        }),
    );
    await Promise.resolve();
    store.clear(session);
    resolveRefresh({ accessToken: "new", expiresAt: Date.now() + 1000 });
    await expect(pending).rejects.toMatchObject({ code: "SESSION_CHANGED" });
    expect(session.tokens).toBeNull();
  });
  it("expires sessions by idle time and clears tokens after a rejected refresh", async () => {
    let now = 0;
    const store = new SessionStore({ now: () => now, ttl: 10 });
    const value = store.create();
    now = 11;
    expect(store.get(value.id)).toBeNull();
    const { session } = fixture();
    session.tokens.expiresAt = 0;
    await expect(
      ensureToken(session, async () => {
        throw new GatewayError("SESSION_EXPIRED", "invalid grant", 401);
      }),
    ).rejects.toThrow("invalid grant");
    expect(session.tokens).toBeNull();
    expect(session.vehicles.size).toBe(0);
  });
  it("clears an expired session with no refresh token instead of leaving it authenticated", async () => {
    const { session } = fixture();
    session.tokens = {
      accessToken: "expired",
      expiresAt: 0,
      refreshToken: null,
    };
    await expect(ensureToken(session, vi.fn())).rejects.toMatchObject({
      code: "SESSION_EXPIRED",
    });
    expect(session.tokens).toBeNull();
    expect(session.guid).toBeNull();
  });
  it("shares a failed refresh, retains account data, and permits a later explicit retry with rotation", async () => {
    const { session } = fixture();
    session.tokens.expiresAt = 0;
    session.profile = { name: "Test owner", email: null };
    const previous = session.tokens;
    const vehicles = session.vehicles;
    const failure = new GatewayError(
      "UNKNOWN_OUTCOME",
      "Connection lost",
      504,
      { unknownOutcome: true },
    );
    const refresh = vi
      .fn()
      .mockRejectedValueOnce(failure)
      .mockResolvedValue({
        accessToken: "new-access",
        refreshToken: "rotated-refresh",
        expiresAt: Date.now() + 3600_000,
      });
    const results = await Promise.allSettled(
      Array.from({ length: 8 }, () => ensureToken(session, refresh)),
    );
    expect(
      results.every(
        (result) => result.status === "rejected" && result.reason === failure,
      ),
    ).toBe(true);
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(session.tokens).toBe(previous);
    expect(session.vehicles).toBe(vehicles);
    expect(session.vehicles.size).toBe(2);
    expect(session.guid).toBe("test-subject");
    expect(session.profile.name).toBe("Test owner");
    expect(session.refreshing).toBeNull();
    expect(await ensureToken(session, refresh)).toBe("new-access");
    expect(refresh).toHaveBeenNthCalledWith(2, "test-refresh");
    expect(session.tokens.refreshToken).toBe("rotated-refresh");
  });
  it("does not let a late refresh rejection expire or replace a new account's refresh", async () => {
    const { session, store } = fixture();
    session.tokens.expiresAt = 0;
    let rejectOld;
    let resolveNew;
    const old = ensureToken(
      session,
      () =>
        new Promise((_resolve, reject) => {
          rejectOld = reject;
        }),
    ).catch((error) => error);
    await Promise.resolve();
    store.clear(session);
    session.guid = "account-b";
    session.tokens = {
      accessToken: "b-old",
      refreshToken: "b-refresh",
      expiresAt: 0,
    };
    const fresh = ensureToken(
      session,
      () =>
        new Promise((resolve) => {
          resolveNew = resolve;
        }),
    );
    await Promise.resolve();
    const current = session.refreshing;
    rejectOld(new GatewayError("SESSION_EXPIRED", "Old token rejected", 401));
    expect(await old).toMatchObject({ code: "SESSION_CHANGED", status: 409 });
    expect(session.guid).toBe("account-b");
    expect(session.refreshing).toBe(current);
    expect(session.tokens.refreshToken).toBe("b-refresh");
    resolveNew({
      accessToken: "b-new",
      refreshToken: "b-rotated",
      expiresAt: Date.now() + 3600_000,
    });
    expect(await fresh).toBe("b-new");
  });
  it("discards a failed refresh after logout without retaining credentials", async () => {
    const { session, store } = fixture();
    session.tokens.expiresAt = 0;
    let reject;
    const pending = ensureToken(
      session,
      () =>
        new Promise((_resolve, rejectRefresh) => {
          reject = rejectRefresh;
        }),
    ).catch((error) => error);
    await Promise.resolve();
    store.clear(session);
    reject(new GatewayError("UPSTREAM_TIMEOUT", "Timed out", 504));
    expect(await pending).toMatchObject({
      code: "SESSION_CHANGED",
      status: 409,
    });
    expect(session.tokens).toBeNull();
    expect(session.guid).toBeNull();
    expect(session.vehicles.size).toBe(0);
    expect(session.refreshing).toBeNull();
  });
});

describe("allowlisted read operations", () => {
  it("uses v2 garage and binds account headers from the server session", () => {
    const { session, config } = fixture();
    const result = buildOperation("garage", {}, session, config, "token");
    expect(result.url.href).toBe(
      "https://oneapi.telematicsct.in/v2/vehicle/guid",
    );
    expect(result.options.headers.get("X-GUID")).toBe("test-subject");
    expect(result.options.headers.get("AUTHORIZATION")).toBe("Bearer token");
  });
  it("sets case-insensitive method headers once and rejects path traversal", () => {
    const { session, config } = fixture();
    config.api.staticHeaders["x-region"] = "IN";
    const request = buildOperation(
      "health-status",
      { vin: "TESTVIN0000000001" },
      session,
      config,
      "t",
    );
    expect(request.options.headers.get("x-region")).toBe("IN");
    for (const YEAR of ["..", "%2e%2e", "2026/../../", "a2026"])
      expect(() =>
        buildOperation(
          "service-expenses",
          { vin: "TESTVIN0000000001", parameters: { YEAR } },
          session,
          config,
          "t",
        ),
      ).toThrow();
  });
  it("discards an old-account garage completion after logout and account replacement", async () => {
    const { store, session, config } = fixture();
    let release;
    const transport = vi.fn(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    const pending = executeOperation(
      "garage",
      {},
      session,
      config,
      {},
      { transport },
    );
    await vi.waitFor(() => expect(transport).toHaveBeenCalledTimes(1));
    store.clear(session);
    session.guid = "new-subject";
    session.tokens = {
      accessToken: "new-account",
      expiresAt: Date.now() + 3600_000,
    };
    release({
      status: 200,
      ok: true,
      data: { payload: [{ vin: "OLDACCOUNT" }] },
    });
    await expect(pending).rejects.toMatchObject({ code: "SESSION_CHANGED" });
    expect(session.vehicles.size).toBe(0);
  });
  it("rejects an arbitrary operation, header override, or unauthorized VIN", () => {
    const { session, config } = fixture();
    expect(() =>
      buildOperation("https://evil.invalid", {}, session, config, "t"),
    ).toThrow();
    expect(() =>
      buildOperation(
        "vehicle-status",
        { vin: "OTHERACCOUNT" },
        session,
        config,
        "t",
      ),
    ).toThrow(/returned by your Toyota account/);
    expect(() =>
      buildOperation(
        "vehicle-status",
        { vin: "TESTVIN0000000001", parameters: { AUTHORIZATION: "t" } },
        session,
        config,
        "t",
      ),
    ).toThrow(/not part/);
  });
  it("matches both native Trips GET contracts and headers for an account-owned hybrid with zero trip flags", () => {
    const { session, config } = fixture();
    const vin = "TESTVIN0000000001";
    session.vehicles.get(vin).features = { trips: 0, tripsLite: 0 };
    config.locale = "en-US";
    config.osVersion = "15";
    config.api.deviceTimezone = "Asia/Calcutta";
    Object.assign(config.api.staticHeaders, {
      "Content-Type": "application/json",
      "X-APPVERSION": "5.1.5",
      "x-user-region": "IN",
      "x-region": "IN",
      "X-OSNAME": "Android",
      "X-CHANNEL": "ONEAPP",
    });
    for (const [id, version] of [
      ["trips", "v3"],
      ["ev-trips", "v4"],
    ]) {
      const request = buildOperation(
        id,
        { vin },
        session,
        config,
        "test-access",
      );
      expect(request.url.href).toBe(
        `https://oneapi.telematicsct.in/${version}/canbus/trip`,
      );
      expect(request.options.method).toBe("GET");
      expect(request.options.body).toBeUndefined();
      const expected = {
        VIN: vin,
        generation: "17CYPLUS",
        "x-brand": "T",
        "Content-Type": "application/json",
        "X-API-KEY": "test-api-key",
        "X-LOCALE": "en-US",
        "X-GUID": "test-subject",
        "X-APPBRAND": "T",
        "X-OSVERSION": "15",
        "X-APPVERSION": "5.1.5",
        "x-user-region": "IN",
        "x-region": "IN",
        "X-OSNAME": "Android",
        "X-CHANNEL": "ONEAPP",
        "X-DEVICE-TIMEZONE": "Asia/Calcutta",
        AUTHORIZATION: "Bearer test-access",
      };
      for (const [name, value] of Object.entries(expected))
        expect(request.options.headers.get(name), name).toBe(value);
      expect(request.options.headers.get("X-CORRELATIONID")).toBe(
        session.correlationId,
      );
      expect(request.options.headers.has("X-APIVERSION")).toBe(false);
      for (const parameters of [
        { startDate: "2020-01-01", endDate: "2026-11-29" },
        { page: "2" },
        { cursor: "next" },
      ])
        expect(() =>
          buildOperation(
            id,
            { vin, parameters },
            session,
            config,
            "test-access",
          ),
        ).toThrow(/not part/);
      expect(() =>
        buildOperation(
          id,
          { vin: "OTHERACCOUNT" },
          session,
          config,
          "test-access",
        ),
      ).toThrow(/returned by your Toyota account/);
    }
  });
  it("preserves fuel vs EV capabilities and cannot execute any recovered write", () => {
    const { session, config } = fixture();
    expect(() =>
      buildOperation(
        "charge-summary",
        { vin: "TESTVIN0000000001" },
        session,
        config,
        "t",
      ),
    ).toThrow(/not available/);
    expect(
      buildOperation(
        "charge-summary",
        { vin: "TESTVIN0000000002" },
        session,
        config,
        "t",
      ).url.pathname,
    ).toBe("/v1/ev/charge/summary");
    expect(() =>
      buildOperation(
        "driver-score",
        { vin: "TESTVIN0000000002" },
        session,
        config,
        "t",
      ),
    ).toThrow(/trips-lite/);
    expect(() =>
      buildOperation(
        "remote-command",
        { vin: "TESTVIN0000000001", confirmation: "confirmed" },
        session,
        config,
        "t",
      ),
    ).toThrow(/registered mobile device token/);
  });
  it("refreshes and replays a read only once after a 401", async () => {
    const { session, config } = fixture();
    const transport = vi
      .fn()
      .mockResolvedValueOnce({ status: 401, ok: false })
      .mockResolvedValue({ status: 401, ok: false });
    const auth = {
      refresh: vi.fn(async () => ({
        accessToken: "new",
        refreshToken: "r",
        expiresAt: Date.now() + 3600_000,
      })),
    };
    await expect(
      executeOperation(
        "vehicle-status",
        { vin: "TESTVIN0000000001" },
        session,
        config,
        auth,
        { transport },
      ),
    ).rejects.toMatchObject({ code: "SESSION_EXPIRED" });
    expect(transport).toHaveBeenCalledTimes(2);
    expect(auth.refresh).toHaveBeenCalledTimes(1);
    expect(session.tokens).toBeNull();
  });
  it("does not refresh twice when a late response rejects the previous token", async () => {
    const { session, config } = fixture();
    let releaseLate;
    const transport = vi.fn(async (_url, options) => {
      if (options.headers.get("AUTHORIZATION") === "Bearer test-access") {
        if (releaseLate === undefined) {
          releaseLate = null;
          return { status: 401, ok: false };
        }
        return new Promise((resolve) => {
          releaseLate = () => resolve({ status: 401, ok: false });
        });
      }
      return { status: 200, ok: true, data: {} };
    });
    const auth = {
      refresh: vi.fn(async () => ({
        accessToken: "new",
        refreshToken: "r",
        expiresAt: Date.now() + 3600_000,
      })),
    };
    const first = executeOperation(
      "vehicle-status",
      { vin: "TESTVIN0000000001" },
      session,
      config,
      auth,
      { transport },
    );
    const second = executeOperation(
      "vehicle-status",
      { vin: "TESTVIN0000000001" },
      session,
      config,
      auth,
      { transport },
    );
    await first;
    releaseLate();
    await second;
    expect(auth.refresh).toHaveBeenCalledTimes(1);
  });
});

describe("bounded transport and secret handling", () => {
  it("never retries an uncertain write and marks its outcome unknown", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error("connection interrupted");
    });
    await expect(
      upstreamJson("https://oneapi.telematicsct.in/v1/global/remote/command", {
        method: "POST",
        write: true,
        fetchImpl,
      }),
    ).rejects.toMatchObject({
      code: "UNKNOWN_OUTCOME",
      details: { unknownOutcome: true },
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
  it("preserves unknown write outcome for malformed and oversized responses after dispatch", async () => {
    for (const response of [
      new Response("invalid json", { status: 200 }),
      new Response("{}", {
        status: 200,
        headers: { "content-length": String(5 * 1024 * 1024) },
      }),
    ]) {
      const fetchImpl = vi.fn(async () => response);
      await expect(
        upstreamJson(
          "https://oneapi.telematicsct.in/v1/global/remote/command",
          { method: "POST", write: true, fetchImpl },
        ),
      ).rejects.toMatchObject({
        code: "UNKNOWN_OUTCOME",
        details: { unknownOutcome: true },
      });
      expect(fetchImpl).toHaveBeenCalledTimes(1);
    }
  });
  it("rejects arbitrary hosts and redirects instead of forwarding credentials", async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(null, {
          status: 302,
          headers: { location: "https://untrusted.invalid" },
        }),
    );
    await expect(
      upstreamJson("https://untrusted.invalid", { fetchImpl }),
    ).rejects.toMatchObject({ code: "UPSTREAM_NOT_ALLOWED" });
    expect(fetchImpl).not.toHaveBeenCalled();
    await expect(
      upstreamJson("https://oneapi.telematicsct.in/v2/vehicle/guid", {
        fetchImpl,
      }),
    ).rejects.toMatchObject({ code: "UPSTREAM_REDIRECT" });
    expect(fetchImpl.mock.calls[0][1].redirect).toBe("manual");
  });
  it("redacts nested authentication and personal identifiers in diagnostics", () => {
    expect(
      redact({
        nested: { access_token: "t", vin: "v", ok: true },
        password: "p",
      }),
    ).toEqual({
      nested: { access_token: "[redacted]", vin: "[redacted]", ok: true },
      password: "[redacted]",
    });
  });
});

/** Build a synthetic token response, never a usable account credential. */
function testTokens(claims = { sub: "test-subject" }) {
  return {
    access_token: "test-access",
    id_token: `header.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.signature`,
    refresh_token: "test-refresh",
    expires_in: 3600,
  };
}

describe("Toyota5.1.5 Auth0 passwordless authentication", () => {
  it("requires explicit existing-account intent before sending any code", async () => {
    const { config, session } = fixture();
    const transport = vi.fn();
    const auth = new ToyotaAuth(config, transport);
    const initial = await auth.start(session);
    expect(initial.stage).toBe("identify");
    expect(transport).not.toHaveBeenCalled();
    await expect(
      auth.answer(session, {
        channel: "0",
        identifier: "owner@example.invalid",
      }),
    ).rejects.toMatchObject({ code: "AUTH_INPUT" });
    expect(transport).not.toHaveBeenCalled();
  });
  it("matches native email start and OTPgrant JSON without a Basic header or registration write", async () => {
    const { config, session } = fixture();
    const transport = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, data: {} })
      .mockResolvedValue({
        ok: true,
        data: testTokens({
          sub: "auth0|test",
          "https://www.toyotaconnected.co.in/claims/guid": "account-guid",
        }),
      });
    const auth = new ToyotaAuth(config, transport);
    await auth.start(session);
    expect(
      (
        await auth.answer(session, {
          channel: "0",
          identifier: "owner@example.invalid",
          existingAccount: "on",
        })
      ).stage,
    ).toBe("otp");
    expect(JSON.parse(transport.mock.calls[0][1].body)).toEqual({
      client_id: "test-client",
      email: "owner@example.invalid",
      send: "code",
      connection: "email",
    });
    expect(transport.mock.calls[0][1].headers.Authorization).toBeUndefined();
    expect(transport.mock.calls[0][1].headers["Content-Type"]).toBe(
      "application/json; charset=utf-8",
    );
    expect((await auth.answer(session, { otp: "123456" })).complete).toBe(true);
    expect(JSON.parse(transport.mock.calls[1][1].body)).toMatchObject({
      grant_type: "http://auth0.com/oauth/grant-type/passwordless/otp",
      username: "owner@example.invalid",
      realm: "email",
      otp: "123456",
      audience: "oneapp",
      scope: "openid profile email phone offline_access",
    });
    expect(session.guid).toBe("account-guid");
    expect(transport).toHaveBeenCalledTimes(2);
  });
  it("normalizes only the India SMS format observed in the native app", async () => {
    const { config, session } = fixture();
    const transport = vi.fn(async () => ({ ok: true, data: {} }));
    const auth = new ToyotaAuth(config, transport);
    await auth.start(session);
    await auth.answer(session, {
      channel: "1",
      identifier: "99999 00000",
      existingAccount: "on",
    });
    expect(JSON.parse(transport.mock.calls[0][1].body)).toMatchObject({
      phone_number: "+919999900000",
      connection: "sms",
    });
  });
  it("prefers custom GUID claim, falls back to sub and rejects missing account identifiers", () => {
    expect(
      accountClaims(
        tokenSet(
          testTokens({
            sub: "fallback",
            "https://www.toyotaconnected.co.in/claims/guid": "preferred",
          }),
        ),
      ).guid,
    ).toBe("preferred");
    expect(accountClaims(tokenSet(testTokens({ sub: "fallback" }))).guid).toBe(
      "fallback",
    );
    expect(() => accountClaims(tokenSet(testTokens({})))).toThrow(
      /account identifier/,
    );
  });
  it("does not restore credentials when logout races OTP validation", async () => {
    const { config, session, store } = fixture();
    let release;
    const transport = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, data: {} })
      .mockImplementation(
        () =>
          new Promise((resolve) => {
            release = resolve;
          }),
      );
    const auth = new ToyotaAuth(config, transport);
    await auth.start(session);
    await auth.answer(session, {
      channel: "0",
      identifier: "owner@example.invalid",
      existingAccount: "on",
    });
    const pending = auth.answer(session, { otp: "123456" });
    await vi.waitFor(() => expect(transport).toHaveBeenCalledTimes(2));
    store.clear(session);
    release({ ok: true, data: testTokens() });
    await expect(pending).rejects.toMatchObject({ code: "SESSION_CHANGED" });
    expect(session.tokens).toBeNull();
  });
  it("keeps an interrupted send explicit and never resends automatically", async () => {
    const { config, session } = fixture();
    const transport = vi.fn(async () => {
      throw new GatewayError(
        "UNKNOWN_OUTCOME",
        "Uncertain dispatched code request.",
        504,
        { unknownOutcome: true },
      );
    });
    const auth = new ToyotaAuth(config, transport);
    await auth.start(session);
    const challenge = await auth.answer(session, {
      channel: "0",
      identifier: "owner@example.invalid",
      existingAccount: "on",
    });
    expect(challenge.stage).toBe("otp");
    expect(challenge.messages.join(" ")).toContain("unconfirmed");
    expect(transport).toHaveBeenCalledTimes(1);
  });
  it("uses JSON refresh/revocation and retains a previous refresh token if rotation omits it", async () => {
    const { config } = fixture();
    const transport = vi.fn(async () => ({
      ok: true,
      data: { access_token: "new", expires_in: 60 },
    }));
    const auth = new ToyotaAuth(config, transport);
    expect((await auth.refresh("previous")).refreshToken).toBe("previous");
    expect(JSON.parse(transport.mock.calls[0][1].body)).toEqual({
      client_id: "test-client",
      grant_type: "refresh_token",
      refresh_token: "previous",
    });
    await auth.revoke("previous");
    expect(JSON.parse(transport.mock.calls[1][1].body)).toEqual({
      client_id: "test-client",
      token: "previous",
    });
  });
  it.each([400, 401, 403])(
    "clears rejected refresh credentials only for an explicit invalid_grant response (HTTP %i)",
    async (status) => {
      const { session, config } = fixture();
      session.tokens.expiresAt = 0;
      const transport = vi.fn(async () => ({
        ok: false,
        status,
        data: {
          error: "invalid_grant",
          error_description: "PRIVATE_PROVIDER_DETAIL",
        },
      }));
      const auth = new ToyotaAuth(config, transport);
      await expect(
        ensureToken(session, (token) => auth.refresh(token)),
      ).rejects.toMatchObject({
        code: "SESSION_EXPIRED",
        status: 401,
        message: "Toyota rejected the session refresh. Sign in again.",
      });
      expect(session.tokens).toBeNull();
      expect(session.guid).toBeNull();
      expect(session.vehicles.size).toBe(0);
      expect(transport).toHaveBeenCalledTimes(1);
    },
  );
  it.each([
    [429, "too_many_requests", 429, "REFRESH_RATE_LIMIT"],
    [408, "request_timeout", 503, "REFRESH_UNAVAILABLE"],
    [500, "server_error", 503, "REFRESH_UNAVAILABLE"],
    [503, "invalid_grant", 503, "REFRESH_UNAVAILABLE"],
    [400, "invalid_client", 502, "REFRESH_FAILED"],
    [401, "invalid_client", 502, "REFRESH_FAILED"],
    [403, "access_denied", 502, "REFRESH_FAILED"],
  ])(
    "retains session state for HTTP %i / %s without automatically retrying",
    async (status, code, expectedStatus, expectedCode) => {
      const { session, config } = fixture();
      session.tokens.expiresAt = 0;
      const previous = session.tokens;
      const transport = vi.fn(async () => ({
        ok: false,
        status,
        data: { error: code },
      }));
      const auth = new ToyotaAuth(config, transport);
      await expect(
        ensureToken(session, (token) => auth.refresh(token)),
      ).rejects.toMatchObject({ code: expectedCode, status: expectedStatus });
      expect(session.tokens).toBe(previous);
      expect(session.guid).toBe("test-subject");
      expect(session.vehicles.size).toBe(2);
      expect(session.refreshing).toBeNull();
      expect(transport).toHaveBeenCalledTimes(1);
    },
  );
  it.each(["connection", "malformed", "incomplete"])(
    "retains credentials after a %s refresh response without hiding the failure",
    async (kind) => {
      const { session, config } = fixture();
      session.tokens.expiresAt = 0;
      const previous = session.tokens;
      const fetchImpl = vi.fn(async () => {
        if (kind === "connection") throw new Error("Network unavailable");
        return new Response(
          kind === "malformed"
            ? "invalid JSON"
            : JSON.stringify({ access_token: "new-but-incomplete" }),
          { status: 200 },
        );
      });
      const auth = new ToyotaAuth(config, (url, options) =>
        upstreamJson(url, { ...options, fetchImpl }),
      );
      await expect(
        ensureToken(session, (token) => auth.refresh(token)),
      ).rejects.toMatchObject({
        code: kind === "incomplete" ? "TOKEN_RESPONSE" : "UNKNOWN_OUTCOME",
      });
      expect(session.tokens).toBe(previous);
      expect(session.guid).toBe("test-subject");
      expect(session.vehicles.size).toBe(2);
      expect(fetchImpl).toHaveBeenCalledTimes(1);
    },
  );
  it("refuses incomplete token responses and honours expiration", () => {
    expect(() => tokenSet({ access_token: "t" })).toThrow(/incomplete/);
    expect(
      tokenSet({ access_token: "t", expires_in: 10 }, "r", () => 1000),
    ).toMatchObject({ expiresAt: 11000, refreshToken: "r" });
    expect(
      tokenSet(
        { access_token: "t", expires_in: 10, refresh_token: "" },
        "previous",
      ).refreshToken,
    ).toBe("previous");
  });
});

describe("same-origin gateway boundary", () => {
  it("renews the cookie with the store idle window, retains it across transient refresh failure, and expires genuine inactivity", async () => {
    let now = 0;
    const store = new SessionStore({ now: () => now, ttl: 30_000 });
    const { session: credentials } = fixture();
    const auth = {
      refresh: vi
        .fn()
        .mockImplementationOnce(async () => {
          now += 5000;
          throw new GatewayError(
            "REFRESH_UNAVAILABLE",
            "Toyota session renewal is temporarily unavailable.",
            503,
          );
        })
        .mockResolvedValue({
          accessToken: "new-access",
          refreshToken: "rotated",
          expiresAt: Date.now() + 3600_000,
        }),
    };
    const transport = vi.fn(async () => ({
      ok: true,
      status: 200,
      data: { payload: [] },
    }));
    await withGateway({ store, auth, transport }, async (base) => {
      const initial = await fetch(base + "/api/session");
      const body = await initial.json();
      const cookie = initial.headers.get("set-cookie").split(";")[0];
      const session = store.get(cookie.split("=")[1]);
      session.tokens = { ...credentials.tokens, expiresAt: 0 };
      session.guid = credentials.guid;
      session.vehicles = credentials.vehicles;
      expect(initial.headers.get("set-cookie")).toContain("Max-Age=30");
      now = 20_000;
      const options = {
        method: "POST",
        headers: {
          cookie,
          Origin: "http://127.0.0.1:5173",
          "X-CSRF-Token": body.csrfToken,
        },
        body: "{}",
      };
      const failed = await fetch(base + "/api/operations/garage", options);
      expect(failed.status).toBe(503);
      expect(failed.headers.get("set-cookie")).toContain(
        cookie + "; HttpOnly; SameSite=Strict; Path=/; Max-Age=25",
      );
      expect(transport).not.toHaveBeenCalled();
      now = 40_000;
      const retained = await fetch(base + "/api/session", {
        headers: { cookie },
      });
      expect(retained.headers.get("set-cookie")).toContain(cookie + ";");
      expect(retained.headers.get("set-cookie")).toContain("Max-Age=30");
      const summary = await retained.json();
      expect(summary.authenticated).toBe(true);
      expect(summary.csrfToken).toBe(body.csrfToken);
      expect(summary.writesEnabled).toBe(false);
      expect(summary).not.toHaveProperty("tokens");
      now = 50_000;
      const recovered = await fetch(base + "/api/operations/garage", options);
      expect(recovered.status).toBe(200);
      expect(auth.refresh).toHaveBeenCalledTimes(2);
      expect(transport).toHaveBeenCalledTimes(1);
      expect(session.tokens.refreshToken).toBe("rotated");
      now = 80_001;
      const expired = await fetch(base + "/api/operations/garage", options);
      expect(expired.status).toBe(401);
      expect(expired.headers.get("set-cookie")).toBeNull();
      expect(session.tokens).toBeNull();
      const replacement = await fetch(base + "/api/session", {
        headers: { cookie },
      });
      expect((await replacement.json()).authenticated).toBe(false);
      expect(replacement.headers.get("set-cookie")).not.toContain(cookie + ";");
      expect(transport).toHaveBeenCalledTimes(1);
    });
  });
  it("does not renew the session through public health or catalog probes", async () => {
    let now = 0;
    const store = new SessionStore({ now: () => now, ttl: 30_000 });
    await withGateway({ store }, async (base) => {
      const initial = await fetch(base + "/api/session");
      const cookie = initial.headers.get("set-cookie").split(";")[0];
      now = 20_000;
      for (const route of ["health", "catalog"]) {
        const response = await fetch(base + "/api/" + route, {
          headers: { cookie },
        });
        expect(response.status).toBe(200);
        expect(response.headers.get("set-cookie")).toBeNull();
      }
      now = 30_001;
      const replacement = await fetch(base + "/api/session", {
        headers: { cookie },
      });
      expect(replacement.headers.get("set-cookie")).not.toContain(cookie + ";");
      expect((await replacement.json()).authenticated).toBe(false);
    });
  });
  it("keeps session secrets private and rejects cross-origin reads and writes", async () => {
    const { config } = fixture();
    const transport = vi.fn();
    const server = createGateway(config, { transport });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const base = `http://127.0.0.1:${server.address().port}`;
    try {
      const sessionResponse = await fetch(base + "/api/session");
      const body = await sessionResponse.json();
      const cookie = sessionResponse.headers.get("set-cookie").split(";")[0];
      expect(sessionResponse.headers.get("set-cookie")).toContain("HttpOnly");
      expect(sessionResponse.headers.get("set-cookie")).toContain(
        "SameSite=Strict",
      );
      expect(body).not.toHaveProperty("tokens");
      const rejected = await fetch(base + "/api/operations/garage", {
        method: "POST",
        headers: {
          cookie,
          Origin: "https://untrusted.invalid",
          "X-CSRF-Token": body.csrfToken,
        },
        body: "{}",
      });
      expect(rejected.status).toBe(403);
      expect(transport).not.toHaveBeenCalled();
      const unauthenticated = await fetch(base + "/api/operations/garage", {
        method: "POST",
        headers: {
          cookie,
          Origin: "http://127.0.0.1:5173",
          "X-CSRF-Token": body.csrfToken,
        },
        body: "{}",
      });
      expect(unauthenticated.status).toBe(401);
      expect(transport).not.toHaveBeenCalled();
      const privateFile = await fetch(base + "/gateway/server.mjs");
      expect(privateFile.status).toBe(404);
    } finally {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
